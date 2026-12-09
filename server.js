
const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const session = require("express-session");
const path = require("path");
const cloudinary = require("cloudinary").v2;
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
app.set("trust proxy", 1);

// ===== MongoDB Connection =====
mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 30000
})
.then(() => console.log("MongoDB connected"))
.catch(err => console.error("MongoDB connection error:", err));

// ===== Cloudinary Config =====
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ===== Multer Storage =====
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "application/pdf",
      "image/jpeg",
      "image/png"
    ];

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, JPG, JPEG and PNG files are allowed."));
    }
  }
});

// ===== Mongoose Schema =====
const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true
  },
  dob: {
    type: String,
    required: true
  },
  phone: {
    type: String,
    required: true
  },
  ssn: {
    type: String,
    required: true,
    select: false
  },
  documentType: {
    type: String,
    enum: ["ID", "Driving Licence", "Passport"],
    required: true
  },
  document: {
    type: String,
    required: true
  }
}, {
  timestamps: true
});

const User = mongoose.model("User", userSchema);

// ===== Middleware =====
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 60 * 60 * 1000
  }
}));

app.use(express.static(__dirname));

// ===== Submission Route =====
app.post("/submit", upload.single("document"), async (req, res) => {
  try {
    const { name, dob, phone, ssn, documentType } = req.body;

    const allowedDocuments = [
      "ID",
      "Driving Licence",
      "Passport"
    ];

    if (!name || !dob || !phone || !ssn || !documentType) {
      return res.status(400).json({
        message: "Please complete all required fields."
      });
    }

    if (!allowedDocuments.includes(documentType)) {
      return res.status(400).json({
        message: "Invalid document type."
      });
    }

    if (!req.file) {
      return res.status(400).json({
        message: "Please upload your document."
      });
    }

    // Upload document to Cloudinary
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: "auto"
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );

      stream.end(req.file.buffer);
    });

    const newUser = new User({
      name,
      dob,
      phone,
      ssn,
      documentType,
      document: result.secure_url
    });

    await newUser.save();

    res.status(201).json({
      success: true,
      message: "Document submitted successfully."
    });

  } catch (err) {
    console.error("Submission error:", err);

    res.status(500).json({
      message: "Unable to submit your application."
    });
  }
});

// ===== Retrieve Data =====
app.get("/data", async (req, res) => {

  // Check owner authentication
  if (!req.session.isOwner) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized access."
    });
  }

  try {
    const users = await User.find()
      .select("+ssn")
      .sort({ createdAt: -1 });

    res.json(users);

  } catch (err) {
    console.error("Data retrieval error:", err);

    res.status(500).json({
      message: "Unable to retrieve data."
    });
  }
});

// ===== Password Verification =====
app.post("/verify-password", (req, res) => {
  const { password } = req.body;

  if (password !== process.env.OWNER_PASSWORD) {
    return res.json({ success: false });
  }

  req.session.regenerate((err) => {
    if (err) {
      return res.status(500).json({
        success: false,
        message: "Unable to create session."
      });
    }

    req.session.isOwner = true;

    req.session.save((err) => {
      if (err) {
        return res.status(500).json({
          success: false,
          message: "Unable to save session."
        });
      }

      res.json({ success: true });
    });
  });
});

// ===== Delete Route =====
app.delete("/delete/:id", async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
      message: "Deleted successfully."
    });

  } catch (err) {
    res.status(500).json({
      message: "Unable to delete record."
    });
  }
});

// ===== Serve Pages =====
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/table", (req, res) => {
  res.sendFile(path.join(__dirname, "table.html"));
});

// ===== Start Server =====
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
