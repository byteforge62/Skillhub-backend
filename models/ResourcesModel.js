const mongoose = require("mongoose");
const {Schema} = mongoose;

const ResourceSchema = new Schema(
  {
    title:{
      type:String,
      required:[true,"Resource title is required"],
      trim:true,
      minLength:2,
      maxLength:200,
    },

    description:{
      type:String,
      trim:true,
      maxLength:1000,
      default:""
    },

    type:{
      type:String,
      enum:["link","document","video","repository"],
      required:[true,"Resource type is required"]
    },

    url:{
      type:String,
      required:[true,"Resource URL is required"],
      trim:true
    },

    thumbnail:{
      type:String,
      trim:true,
      default:null
    },

    category:{
      type:Schema.Types.ObjectId,
      ref:"Category",
      default:null,
      index:true
    },

    tags:{
      type:[String],
      default:[]
    },

    /**
     * Cost posture declared by the author. Null means "not stated" so the UI
     * omits the badge instead of guessing a paywall from the domain.
     */
    pricing:{
      type:String,
      enum:{
        values:["free","freemium","paid"],
        message:"Invalid pricing label"
      },
      default:null
    },

    /** Author's own estimate, in minutes. Null means "not stated". */
    estimatedMinutes:{
      type:Number,
      min:[0,"Estimated time cannot be negative"],
      max:[6000,"Estimated time cannot exceed 6000 minutes"],
      default:null
    },

    /**
     * Result of the scheduled link check. Server-owned: `unchecked` means the
     * worker has not visited this URL yet, and `restricted` means the host
     * answered 401/403/429 rather than that the page is gone.
     */
    linkStatus:{
      type:String,
      enum:{
        values:["unchecked","ok","broken","restricted","unreachable"],
        message:"Invalid link status"
      },
      default:"unchecked",
      index:true,
    },

    linkStatusCode:{
      type:Number,
      default:null,
    },

    linkCheckedAt:{
      type:Date,
      default:null,
    },

    /** Short, user-safe reason for the last non-ok result. */
    linkError:{
      type:String,
      trim:true,
      maxLength:200,
      default:null,
    },

    createdBy:{
      type:Schema.Types.ObjectId,
      ref:"User",
      required:true,
      index:true,
    }
  },
  {
    timestamps:true,
  }
);

ResourceSchema.index({createdBy:1,createdAt:-1});
ResourceSchema.index({type:1,createdAt:-1});
ResourceSchema.index({pricing:1,createdAt:-1});
ResourceSchema.index({linkStatus:1,linkCheckedAt:1});

module.exports = mongoose.model("Resource",ResourceSchema);