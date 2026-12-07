const mongoose = require("mongoose");
const {Schema} = mongoose;

const LessonBlockSchema = new Schema({
    type:{
        type:String,
        enum:[
            "text",
            "code",
            "image",
            "video",
            "callout",
            "resource",
            "quiz",
            "tool"

        ],
        required: true,
    },

    order:{
        type:Number,
        required:true,
        min:1,
    },

    data:{
        type: Schema.Types.Mixed,
        required: true
    }
},{
    _id: true,
});

/*
 * Optional interactive visual attached to a lesson. Kept as its own sub-schema
 * with `default: null` so every existing lesson stays valid without migration.
 */
const VisualNodeSchema = new Schema(
    {
        id:{
            type:String,
            required:true,
            trim:true,
            maxlength:80,
        },
        label:{
            type:String,
            required:true,
            trim:true,
            maxlength:120,
        },
        category:{
            type:String,
            required:true,
            enum:["client","server","database","queue","security","container"],
        },
        x:{ type:Number, required:true, default:0 },
        y:{ type:Number, required:true, default:0 },
        hoverSummary:{
            type:String,
            trim:true,
            maxlength:280,
            default:"",
        },
        deepDetail:{
            type:String,
            trim:true,
            maxlength:2000,
            default:"",
        },
        codeSnippet:{
            type:String,
            maxlength:4000,
            default:"",
        },
    },
    { _id:false },
);

const VisualEdgeSchema = new Schema(
    {
        from:{ type:String, required:true, trim:true, maxlength:80 },
        to:{ type:String, required:true, trim:true, maxlength:80 },
        label:{ type:String, trim:true, maxlength:120, default:"" },
        stepOrder:{ type:Number, required:true, min:1, default:1 },
    },
    { _id:false },
);

const VisualSceneSchema = new Schema(
    {
        visualMode:{
            type:String,
            required:true,
            enum:[
                "network-flow",
                "v8-runtime",
                "dom-tree",
                "database-lock",
                "docker-pipeline",
                "custom-diagram",
            ],
        },
        title:{
            type:String,
            required:true,
            trim:true,
            maxlength:120,
        },
        nodes:{ type:[VisualNodeSchema], default:[] },
        edges:{ type:[VisualEdgeSchema], default:[] },
    },
    { _id:false },
);

const LessonSchema = new Schema({
    section:{
        type:Schema.Types.ObjectId,
        ref:"CourseSection",
        required:true,
        index:true,
    },

    title:{
        type:String,
        required:[true,"Lesson title is required"],
        trim:true,
        minLength:2,
        maxLength:200,
    },

    description:{
        type:String,
        trim:true,
        maxlength: 1000,
        default: "",
    },

    blocks:{
        type: [LessonBlockSchema],
        default:[]
    },

    visualScene:{
        type: VisualSceneSchema,
        default: null,
    },

    duration:{
        type:Number,
        min:0,
        default:0
    },

    order:{
        type:Number,
        required:true,
        min:1
    },
    isPreview:{
        type:Boolean,
        default:false
    },
    status:{
        type:String,
        enum:["draft","published"],
        default:"draft"
    }
},{
    timestamps:true,
})

LessonSchema.index(
    { section:1,order:1},
    { unique:true }
)

module.exports = mongoose.model("Lesson",LessonSchema);