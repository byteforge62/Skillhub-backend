const { Server } = require("socket.io");
const mongoose = require("mongoose");
const MessagesModel = require("./models/MessagesModel");
const User = require("./models/UserModel");
const Community = require("./models/CommunityModel");
const { verifyAccessToken } = require("./utils/jwt");
const RefreshTokenModel = require("./models/RefreshTokenModel");
const StudyRoomService = require("./services/StudyRoomService");
const { createSocketRateLimiter } = require("./utils/socketRateLimiter");

const positiveNumber = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

// Shared by every connection: limits are per user, so a modified client cannot
// multiply its budget by opening more sockets.
const SOCKET_RATE_WINDOW_MS = positiveNumber(
  process.env.SOCKET_RATE_LIMIT_WINDOW_MS,
  10000,
);
const noteLimiter = createSocketRateLimiter({
  windowMs: SOCKET_RATE_WINDOW_MS,
  max: positiveNumber(process.env.SOCKET_NOTE_RATE_LIMIT_MAX, 60),
});
const cursorLimiter = createSocketRateLimiter({
  windowMs: SOCKET_RATE_WINDOW_MS,
  max: positiveNumber(process.env.SOCKET_CURSOR_RATE_LIMIT_MAX, 200),
});
const { corsOrigin } = require("./config/corsOrigin");

let io = null;

// Community rooms are named by the server from a validated id; a client can
// never choose an arbitrary room name.
const communityRoom = (communityId) => `community:${String(communityId)}`;

/**
 * Emits to everyone watching a community. Safe to call before socket.io is
 * initialised (tests, scripts) and never lets a failed emit break a write.
 */
const emitToCommunity = (communityId, event, payload) => {
  if (!io || !communityId) return;

  try {
    io.to(communityRoom(communityId)).emit(event, payload);
  } catch (error) {
    console.error("Community emit error:", error.message);
  }
};

// Study rooms hold a shared note in MongoDB and cursors in memory. Presence is
// per socket, so two tabs of the same learner appear as two cursors.
const STUDY_ROOM_PREFIX = "study_room:";
const studyRoomKey = (roomId) => `${STUDY_ROOM_PREFIX}${String(roomId)}`;

const CURSOR_COLORS = ["#2563eb", "#db2777", "#ea580c", "#0f766e", "#7c3aed"];

const colorForUser = (userId) => {
  const value = String(userId || "");
  let hash = 0;

  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }

  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
};

// roomId -> Map<socketId, participant>
const studyPresence = new Map();

const presenceFor = (roomId) =>
  Array.from(studyPresence.get(String(roomId))?.values() || []);

const dropPresence = (roomId, socketId) => {
  const participants = studyPresence.get(String(roomId));
  if (!participants) return [];

  participants.delete(socketId);
  if (participants.size === 0) studyPresence.delete(String(roomId));

  return presenceFor(roomId);
};

const leaveStudyRoom = (roomId, socket) => {
  const room = studyRoomKey(roomId);
  if (!socket.rooms.has(room)) return;

  const participants = dropPresence(roomId, socket.id);
  socket.leave(room);

  // The room just emptied: start its grace period now, so a refresh (which
  // leaves and rejoins within a second) cannot close it underneath the reader.
  if (participants.length === 0) {
    Promise.resolve(StudyRoomService.touchStudyRoom(roomId)).catch((error) =>
      console.error("Study room touch error:", error.message),
    );
  }

  if (io) {
    io.to(room).emit("study_room:presence", {
      roomId: String(roomId),
      participants,
    });
  }
};

// How often the sweep looks for rooms to close. STUDY_ROOM_SWEEP_MS changes it.
const STUDY_ROOM_SWEEP_MS = positiveNumber(
  process.env.STUDY_ROOM_SWEEP_MS,
  60 * 1000,
);

/**
 * Closes study rooms past their two-hour limit and rooms that have been empty
 * for the grace period, then tells anyone still watching the room that it is
 * over. Presence is per-process, so a room with a socket here is never swept.
 */
const sweepStudyRooms = async () => {
  try {
    const ended = [
      ...(await StudyRoomService.endExpiredStudyRooms()),
      ...(await StudyRoomService.endIdleStudyRooms({
        activeRoomIds: Array.from(studyPresence.keys()),
        idleBefore: new Date(Date.now() - StudyRoomService.EMPTY_ROOM_GRACE_MS),
      })),
    ];

    ended.forEach(({ roomId, reason }) => {
      studyPresence.delete(String(roomId));

      if (!io) return;

      const room = studyRoomKey(roomId);
      io.to(room).emit("study_room:ended", { roomId: String(roomId), reason });
      io.in(room).socketsLeave(room);
    });
  } catch (error) {
    console.error("Study room sweep error:", error.message);
  }
};

const participantFor = (socket) => ({
  userId: String(socket.userId),
  name: socket.user?.fullname || "Learner",
  avatar: socket.user?.avatar || null,
  color: colorForUser(socket.userId),
  position: null,
});
// User id -> socket id. Direct messages are addressed to the user, never to a
// socket, so a reconnect with a new socket id keeps working.
const connectedUsers = new Map(); // userId -> socketId

const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ["GET", "POST"],
      credentials: true
    },
    transports: ["websocket", "polling"],
    pingTimeout: 60000,
    pingInterval: 25000
  });

  // One minute is enough resolution for a two-hour limit and a two-minute
  // empty-room grace, and `unref` keeps the timer out of process shutdown.
  const sweepTimer = setInterval(sweepStudyRooms, STUDY_ROOM_SWEEP_MS);
  sweepTimer.unref?.();
  httpServer.on?.("close", () => clearInterval(sweepTimer));

  // JWT Authentication middleware for Socket.IO
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.query.token;
      
      if (!token) {
        return next(new Error("Authentication error: Token required"));
      }

      const decoded = verifyAccessToken(token);
      socket.sessionId = decoded.sessionId ? String(decoded.sessionId) : null;

      // A socket tied to a deleted or revoked session cannot connect or
      // reconnect, so logging out another device ends its live connection.
      if (socket.sessionId) {
        const session = await RefreshTokenModel.findById(socket.sessionId)
          .select("_id userId isRevoked expiresAt")
          .lean();
        const expired =
          session?.expiresAt && new Date(session.expiresAt) <= new Date();

        if (!session || session.isRevoked || expired) {
          return next(new Error("Authentication error: Session has been revoked"));
        }
      }

      socket.userId = decoded.id || decoded._id || decoded.userId;
      socket.user = await User.findById(socket.userId).select("fullname name email avatar");
      if (!socket.userId || !socket.user) {
        return next(new Error("Authentication error: User not found"));
      }
      
      next();
    } catch (err) {
      console.error("Socket auth error:", err.message);
      next(new Error("Authentication error: Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    console.log(`✅ User connected: ${socket.userId} (Socket: ${socket.id})`);
    
    // Trust the token, not the handshake payload: the room name comes from the
    // verified user id so a client cannot listen on someone else's messages.
    connectedUsers.set(socket.userId.toString(), socket.id);
    
    // Join personal room for direct messages
    socket.join(socket.userId.toString());
    
    // Broadcast online status to friends
    socket.broadcast.emit("user_online", { userId: socket.userId });

    // ===============================
    // MESSAGE EVENTS
    // ===============================
    const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id || ""));
    const isParticipant = (message, userId) =>
      message.senderId.toString() === userId.toString() ||
      message.receiverId.toString() === userId.toString();
    const emitValidationError = (message, tempId) =>
      socket.emit("error", { message, tempId });
    
    socket.on("send_message", async (data) => {
      try {
        const { tempId, receiverId, text, replyTo } = data;
        const senderId = socket.userId;
        if (
          !isValidId(receiverId) ||
          receiverId.toString() === senderId.toString() ||
          typeof text !== "string" ||
          !text.trim() ||
          text.length > 5000
        ) {
          return emitValidationError("Invalid message data", tempId);
        }
        const receiver = await User.findById(receiverId).select("_id");
        if (!receiver) {
          return emitValidationError("Recipient not found", tempId);
        }
        if (replyTo) {
          if (!isValidId(replyTo)) {
            return emitValidationError("Invalid reply target", tempId);
          }
          const parent = await MessagesModel.findById(replyTo);
          if (!parent || !isParticipant(parent, senderId)) {
            return emitValidationError("Reply target not found", tempId);
          }
          const otherParticipant =
            parent.senderId.toString() === senderId.toString()
              ? parent.receiverId.toString()
              : parent.senderId.toString();
          if (otherParticipant !== receiverId.toString()) {
            return emitValidationError(
              "Reply recipient must match the conversation",
              tempId,
            );
          }
        }

        // Persist first, broadcast second. If the insert fails the sender gets
        // an error event and can retry, instead of everyone seeing a message
        // that was never stored.
        const message = await MessagesModel.create({
          senderId,
          receiverId,
          text: text.trim(),
          replyTo: replyTo || null,
          read: false
        });

        // Populate for response
        const populatedMessage = await MessagesModel.findById(message._id)
          .populate("senderId", "fullname name email avatar")
          .populate("replyTo", "text")
          .populate("reactions.userId", "fullname");

        // Emit to receiver's room
        io.to(receiverId.toString()).emit("new_message", {
          message: populatedMessage,
          tempId
        });

        // Confirm to sender
        socket.emit("message_sent", {
          message: populatedMessage,
          tempId
        });

        // Send notification if receiver is offline
        const receiverSocketId = connectedUsers.get(receiverId.toString());
        if (!receiverSocketId) {
          // You can integrate with your notification system here
          console.log(`User ${receiverId} is offline, notification queued`);
        }

      } catch (err) {
        console.error("Send message error:", err);
        socket.emit("error", {
          message: "Failed to send message",
          tempId: data && data.tempId,
        });
      }
    });

    socket.on("edit_message", async (data) => {
      try {
        const { messageId, text } = data;
        if (!isValidId(messageId) || typeof text !== "string" || !text.trim() || text.length > 5000) {
          return emitValidationError("Invalid message data");
        }
        
        let message = await MessagesModel.findById(messageId);
        if (!message || message.senderId.toString() !== socket.userId.toString()) {
          return emitValidationError("Unauthorized or message not found");
        }

        message.text = text.trim();
        message.isEdited = true;
        await message.save();

        const populatedMessage = await MessagesModel.findById(message._id)
          .populate("senderId", "fullname name email avatar")
          .populate("replyTo", "text")
          .populate("reactions.userId", "fullname");

        // Notify both sender and receiver
        io.to([socket.userId.toString(), message.receiverId.toString()]).emit("message_edited", {
          message: populatedMessage
        });

      } catch (err) {
        console.error("Edit message error:", err);
        socket.emit("error", { message: "Failed to edit message" });
      }
    });

    socket.on("delete_message", async (data) => {
      try {
        const { messageId } = data;
        if (!isValidId(messageId)) {
          return emitValidationError("Invalid message ID");
        }
        
        const message = await MessagesModel.findById(messageId);
        if (!message || message.senderId.toString() !== socket.userId.toString()) {
          return emitValidationError("Unauthorized or message not found");
        }

        const receiverId = message.receiverId.toString();
        await MessagesModel.findByIdAndDelete(messageId);

        // Notify both users
        io.to([socket.userId.toString(), receiverId.toString()]).emit("message_deleted", {
          messageId
        });

      } catch (err) {
        console.error("Delete message error:", err);
        socket.emit("error", { message: "Failed to delete message" });
      }
    });

    socket.on("add_reaction", async (data) => {
      try {
        const { messageId, emoji } = data;
        const userId = socket.userId;
        if (
          !isValidId(messageId) ||
          typeof emoji !== "string" ||
          !emoji.trim() ||
          emoji.length > 32
        ) {
          return emitValidationError("Invalid reaction data");
        }

        let message = await MessagesModel.findById(messageId);
        if (!message) {
          return socket.emit("error", { message: "Message not found" });
        }
        if (!isParticipant(message, userId)) {
          return emitValidationError("Not authorized to react to this message");
        }

        const existingIndex = message.reactions.findIndex(
          (r) => r.userId.toString() === userId.toString()
        );

        if (existingIndex >= 0) {
          if (message.reactions[existingIndex].emoji === emoji) {
            // Remove reaction if same emoji clicked
            message.reactions.splice(existingIndex, 1);
          } else {
            // Update reaction
            message.reactions[existingIndex].emoji = emoji;
          }
        } else {
          message.reactions.push({ userId, emoji });
        }

        await message.save();
        
        const populatedMessage = await message.populate("reactions.userId", "fullname");

        // Notify conversation participants
        const room = [message.senderId.toString(), message.receiverId.toString()];
        io.to(room).emit("reaction_updated", { message: populatedMessage });

      } catch (err) {
        console.error("Reaction error:", err);
        socket.emit("error", { message: "Failed to add reaction" });
      }
    });

    // ===============================
    // TYPING INDICATORS
    // ===============================
    
    socket.on("typing", (data) => {
      const { receiverId } = data;
      socket.to(receiverId.toString()).emit("user_typing", {
        userId: socket.userId
      });
    });

    socket.on("stop_typing", (data) => {
      const { receiverId } = data;
      socket.to(receiverId.toString()).emit("user_stop_typing", {
        userId: socket.userId
      });
    });

    // ===============================
    // READ RECEIPTS
    // ===============================
    
    socket.on("mark_read", async (data) => {
      try {
        const { messageId } = data;
        if (!isValidId(messageId)) {
          return emitValidationError("Invalid message ID");
        }
        
        const message = await MessagesModel.findOneAndUpdate(
          { _id: messageId, receiverId: socket.userId, read: false },
          { read: true },
          { new: true }
        );

        if (message) {
          // Notify sender that message was read
          io.to(message.senderId.toString()).emit("message_read", {
            messageId: message._id,
            readAt: new Date()
          });
        }
      } catch (err) {
        console.error("Mark read error:", err);
      }
    });

    socket.on("mark_all_read", async (data) => {
      try {
        const { senderId } = data;
        if (!isValidId(senderId) || senderId.toString() === socket.userId.toString()) {
          return emitValidationError("Invalid sender ID");
        }
        
        const result = await MessagesModel.updateMany(
          { senderId, receiverId: socket.userId, read: false },
          { read: true }
        );

        if (result.modifiedCount > 0) {
          io.to(senderId.toString()).emit("messages_read", {
            by: socket.userId
          });
        }
      } catch (err) {
        console.error("Mark all read error:", err);
      }
    });

    // ===============================
    // FRIEND REQUEST EVENTS
    // ===============================
    
    socket.on("send_friend_request", (data) => {
      const { recipientId } = data;
      io.to(recipientId.toString()).emit("friend_request_received", {
        from: socket.userId
      });
    });

    socket.on("friend_request_response", (data) => {
      const { requestId, status } = data;
      // Broadcast to update friend lists
      socket.broadcast.emit("friend_request_updated", { requestId, status });
    });

    // ===============================
    // CONVERSATION MANAGEMENT
    // ===============================
    
    socket.on("join_conversation", (data) => {
      const { friendId } = data;
      const roomName = [socket.userId.toString(), friendId.toString()].sort().join("_");
      socket.join(roomName);
      console.log(`User ${socket.userId} joined room ${roomName}`);
    });

    socket.on("leave_conversation", (data) => {
      const { friendId } = data;
      const roomName = [socket.userId.toString(), friendId.toString()].sort().join("_");
      socket.leave(roomName);
    });

    // ===============================
    // COMMUNITY ROOMS
    // ===============================
    // Read access is the same as the HTTP feed: any signed-in member may watch
    // a community. The room name is derived here, never taken from the client.
    let communityJoins = 0;

    socket.on("join_community", async (data) => {
      try {
        const communityId = String(data?.communityId || "");

        if (!mongoose.Types.ObjectId.isValid(communityId)) {
          return emitValidationError("Invalid community ID");
        }

        if (communityJoins >= 20) {
          return emitValidationError("Too many community subscriptions");
        }

        const community = await Community.findById(communityId).select("_id");
        if (!community) {
          return emitValidationError("Community not found");
        }

        communityJoins += 1;
        socket.join(communityRoom(communityId));
        socket.emit("community_joined", { communityId });
      } catch (error) {
        console.error("Join community error:", error.message);
        emitValidationError("Could not join the community room");
      }
    });

    socket.on("leave_community", (data) => {
      const communityId = String(data?.communityId || "");

      if (mongoose.Types.ObjectId.isValid(communityId)) {
        socket.leave(communityRoom(communityId));
      }
    });

    // ===============================
    // STUDY ROOM EVENTS
    // ===============================
    let studyRoomJoins = 0;
    let lastCursorAt = 0;

    socket.on("study_room:join", async (data) => {
      try {
        const roomId = String(data?.roomId || "");

        if (!isValidId(roomId)) {
          return emitValidationError("Invalid study room ID");
        }

        if (studyRoomJoins >= 10) {
          return emitValidationError("Too many study rooms in one session");
        }

        // Membership is checked before the socket is allowed into the room, so
        // a non-member can neither read edits nor see who is studying.
        await StudyRoomService.assertMember(roomId, socket.userId);

        const room = studyRoomKey(roomId);
        const participants = studyPresence.get(roomId) || new Map();
        participants.set(socket.id, participantFor(socket));
        studyPresence.set(roomId, participants);

        studyRoomJoins += 1;
        socket.join(room);

        io.to(room).emit("study_room:presence", {
          roomId,
          participants: presenceFor(roomId),
        });
      } catch (error) {
        emitValidationError(error?.message || "Could not join the study room");
      }
    });

    socket.on("study_room:leave", (data) => {
      const roomId = String(data?.roomId || "");
      if (isValidId(roomId)) leaveStudyRoom(roomId, socket);
    });

    socket.on("study_room:note", async (data) => {
      try {
        const roomId = String(data?.roomId || "");

        if (!isValidId(roomId)) {
          return emitValidationError("Invalid study room ID");
        }

        // The client coalesces keystrokes and sends one write at a time, so
        // every emit here must resolve: accepted, rejected, or a conflict.
        // Dropping writes silently would leave that client's save in flight.
        const limit = noteLimiter.consume(String(socket.userId));

        if (!limit.allowed) {
          socket.emit("study_room:note:rejected", {
            roomId,
            retryAfterMs: limit.retryAfterMs,
            message:
              "Too many note edits in a short time. Wait a moment, then edit again.",
          });
          return;
        }

        const updated = await StudyRoomService.updateNote({
          roomId,
          userId: socket.userId,
          note: data?.note,
          expectedVersion: data?.noteVersion,
        });

        // A stale write is rejected, not merged: the sender gets the current
        // note and decides whether to reload or overwrite it deliberately.
        if (updated.conflict) {
          socket.emit("study_room:note:conflict", {
            ...updated,
            roomId,
          });
          return;
        }

        io.to(studyRoomKey(roomId)).emit("study_room:note", {
          ...updated,
          roomId,
          actorId: String(socket.userId),
          // Echoed so the sending tab can recognise its own edit. User ids are
          // not enough: the same account may have the room open in two tabs.
          clientId:
            typeof data?.clientId === "string"
              ? data.clientId.slice(0, 64)
              : null,
        });
      } catch (error) {
        emitValidationError(error?.message || "Could not save the note");
      }
    });

    socket.on("study_room:cursor", (data) => {
      const roomId = String(data?.roomId || "");
      const position = data?.position;
      const now = Date.now();

      if (!isValidId(roomId) || !position) return;
      if (now - lastCursorAt < 60) return;

      // Cursors are ephemeral, so over-limit updates are dropped rather than
      // reported; the throttle above is the first line of defence.
      if (!cursorLimiter.consume(String(socket.userId)).allowed) return;

      lastCursorAt = now;

      const line = Number(position.line);
      const column = Number(position.column);
      const safePosition = {
        line: Number.isFinite(line) ? Math.max(0, Math.min(line, 5000)) : 0,
        column: Number.isFinite(column)
          ? Math.max(0, Math.min(column, 20000))
          : 0,
      };

      const participants = studyPresence.get(roomId);
      const me = participants?.get(socket.id);
      if (!me) return;

      me.position = safePosition;

      socket.to(studyRoomKey(roomId)).emit("study_room:cursor", {
        roomId,
        userId: String(socket.userId),
        name: me.name,
        color: me.color,
        position: safePosition,
      });
    });

    // ===============================
    // DISCONNECT HANDLER
    // ===============================

    // Socket.IO clears `socket.rooms` before "disconnect" fires, so presence
    // must be dropped on "disconnecting", while the room list still exists.
    socket.on("disconnecting", () => {
      [...socket.rooms]
        .filter((room) => room.startsWith(STUDY_ROOM_PREFIX))
        .forEach((room) =>
          leaveStudyRoom(room.slice(STUDY_ROOM_PREFIX.length), socket),
        );
    });

    socket.on("disconnect", (reason) => {
      console.log(`❌ User disconnected: ${socket.userId} (Reason: ${reason})`);
      const userId = socket.userId.toString();
      if (connectedUsers.get(userId) === socket.id) {
        // Another socket of the same account may still be open (for example
        // this device after another device was signed out). Keep the account
        // marked online while at least one socket remains.
        const remaining = [...io.sockets.sockets.values()].find(
          (other) =>
            other.id !== socket.id &&
            other.userId &&
            other.userId.toString() === userId,
        );
        if (remaining) {
          connectedUsers.set(userId, remaining.id);
        } else {
          connectedUsers.delete(userId);
        }
      }
      socket.broadcast.emit("user_offline", { userId: socket.userId });
    });
  });

  return io;
};

// Helper functions for HTTP controllers
const emitToUser = (userId, event, data) => {
  if (io) {
    io.to(userId.toString()).emit(event, data);
  }
};

// True while the account has a connected socket. Used by the single-device
// login guard so a device that is actively open is never treated as idle.
const isUserOnline = (userId) =>
  Boolean(userId) && connectedUsers.has(String(userId));

// Closes every open socket of the user except sockets on the current session.
// Sends an event first so the other device can return to the login screen at
// once instead of waiting for its next API call.
const disconnectOtherDeviceSockets = (userId, currentSessionId) => {
  if (!io || !userId) return 0;

  let disconnected = 0;

  for (const socket of io.sockets.sockets.values()) {
    if (String(socket.userId) !== String(userId)) continue;
    if (!socket.sessionId) continue;
    if (
      currentSessionId &&
      String(socket.sessionId) === String(currentSessionId)
    ) {
      continue;
    }

    socket.emit("session_revoked", {
      message: "You were signed out from another device.",
    });
    socket.disconnect(true);
    disconnected += 1;
  }

  return disconnected;
};

const getIO = () => {
  if (!io) {
    throw new Error("Socket.IO not initialized");
  }
  return io;
};

module.exports = {
  initializeSocket,
  emitToUser,
  emitToCommunity,
  communityRoom,
  getIO,
  isUserOnline,
  disconnectOtherDeviceSockets,
  sweepStudyRooms,
};