const eventEmitter = require("./EventEmitter")
const ActivityLog = require("../models/ActivityLogModel")
const NotificationService = require("../services/NotificationService")
const Course = require("../models/CoursesModel")
const User = require("../models/UserModel")
const UserSettings = require("../models/UserSettingsModel")

/**
 * In-app notifications follow the recipient's preferences. A missing settings
 * document means "defaults", which share these notifications.
 */
const allowsNotification = async (userId, field) => {
  if (!field) return true
  const settings = await UserSettings.findOne({ userId }).select(field).lean()
  return !settings || settings[field] !== false
}

const displayName = async (userId) => {
  if (!userId) return "Someone"
  const user = await User.findById(userId).select("fullname").lean()
  return user?.fullname || "Someone"
}

const communityLink = (post) =>
  post?.communityId ? `/communities/${post.communityId}` : "/communities"

eventEmitter.on("ENROLLMENT_CREATED", async (payload) => {
  const { userId, courseId } = payload
  try {
    const course = await Course.findById(courseId).select("title")
    if (!course) {
      throw new Error(`Course ${courseId} not found for enrollment notification`)
    }
    const courseTitle = course.title
    await ActivityLog.create({
      userId,
      action: "ENROLLED",
      targetType: "Course",
      targetId: courseId,
      message: `You enrolled in course ${courseTitle}`,
    })
    await NotificationService.createNotification({
      userId,
      type: "COURSE_ENROLLMENT",
      message: `You have successfully enrolled in course ${courseTitle}`,
      link: `/learning/${courseId}`,
      data: { courseId: String(courseId) },
    })
  } catch (err) {
    console.error("Enrollment notification error:", err.message)
  }
})

eventEmitter.on("post-created", async (payload) => {
  const { userId, postId } = payload
  try {
    await ActivityLog.create({
      userId,
      action: "POST_CREATED",
      targetType: "Post",
      targetId: postId,
      message: `User created a new post with id ${postId}`,
    })
    await NotificationService.createNotification({
      userId,
      type: "POST_CREATED",
      message: "Your post has been created successfully",
      link: "/communities",
      data: { postId: String(postId) },
    })
  } catch (err) {
    console.error("Post notification error (created):", err.message)
  }
})

eventEmitter.on("post-Liked", async ({ post, likedBy }) => {
  try {
    if (post.userId.toString() === likedBy.toString()) return
    if (!(await allowsNotification(post.userId, "communityReplies"))) return

    const actorName = await displayName(likedBy)

    await ActivityLog.create({
      userId: likedBy,
      action: "POST_LIKED",
      targetType: "Post",
      targetId: post._id,
      message: `${actorName} upvoted a discussion`,
    })

    await NotificationService.createNotification({
      userId: post.userId,
      type: "like",
      actorId: likedBy,
      message: `${actorName} upvoted your post`,
      link: communityLink(post),
      data: { postId: String(post._id) },
    })
  } catch (err) {
    console.error("Notification Error (postLiked):", err.message)
  }
})

eventEmitter.on("post-Commented", async ({ post, comment, commentedBy }) => {
  try {
    if (post.userId.toString() === commentedBy.toString()) return
    if (!(await allowsNotification(post.userId, "communityReplies"))) return

    const actorName = await displayName(commentedBy)
    const excerpt = String(comment || "").slice(0, 80)

    await NotificationService.createNotification({
      userId: post.userId,
      type: "comment",
      actorId: commentedBy,
      message: `${actorName} asked a doubt on your post${excerpt ? `: “${excerpt}”` : ""}`,
      link: communityLink(post),
      data: { postId: String(post._id), comment: excerpt },
    })
  } catch (err) {
    console.error("Notification Error (postCommented):", err.message)
  }
})

eventEmitter.on("post-Replied", async ({ post, reply, repliedBy, commentOwner }) => {
  try {
    const actorName = await displayName(repliedBy)
    const recipients = [post.userId, commentOwner].filter(Boolean)

    await Promise.all(
      recipients.map(async (recipientId) => {
        if (recipientId.toString() === repliedBy.toString()) return
        if (!(await allowsNotification(recipientId, "communityReplies"))) return

        await NotificationService.createNotification({
          userId: recipientId,
          type: "reply",
          actorId: repliedBy,
          message: `${actorName} replied to a doubt in your discussion`,
          link: communityLink(post),
          data: {
            postId: String(post._id),
            reply: String(reply || "").slice(0, 80),
          },
        })
      }),
    )
  } catch (err) {
    console.error("Notification Error (postReplied):", err.message)
  }
})
