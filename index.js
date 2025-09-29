require("dotenv").config();
const express = require("express");
const multer = require("multer");
const { MongoClient, ObjectId } = require("mongodb");
const { OpenAI } = require("openai");
const path = require("path");
const fs = require("fs");

const app = express();
// Serve static files from 'public' directory
app.use(express.static(path.join(__dirname, "public")));
// Serve dashboard at root URL

// ...existing code...
// index.js
// Main server file for Node.js + Express + MongoDB + OpenAI dashboard
// Replace OPENAI_API_KEY and MONGO_URI in .env before running

const upload = multer({ dest: "uploads/" });
const PORT = process.env.PORT || 3001;
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
// MongoDB setup
const mongoUri = process.env.MONGO_URI;
const client = new MongoClient(mongoUri);
let usersCollection;

// OpenAI setup
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Temporary route to add 10 random users for testing
app.get("/api/add-random-users", async (req, res) => {
  const names = [
    ["Alice", "Smith"],
    ["Bob", "Johnson"],
    ["Charlie", "Williams"],
    ["David", "Brown"],
    ["Eva", "Jones"],
    ["Frank", "Garcia"],
    ["Grace", "Martinez"],
    ["Helen", "Davis"],
    ["Ian", "Lopez"],
    ["Julia", "Wilson"],
  ];
  const users = names.map(([firstName, lastName], i) => ({
    firstName,
    lastName,
    age: Math.floor(Math.random() * 50) + 20,
  }));
  await usersCollection.insertMany(users);
  res.json({ success: true, count: users.length });
});
// ...existing code...
// Connect to MongoDB
async function connectDB() {
  try {
    await client.connect();
    const db = client.db("aidb");
    usersCollection = db.collection("user");
    console.log("Connected to MongoDB");
  } catch (err) {
    console.error("MongoDB connection error:", err);
  }
}
connectDB();

// Simple in-memory session state
const sessions = {};
function getSession(id) {
  if (!sessions[id]) sessions[id] = { step: null, user: {} };
  return sessions[id];
}

// Route: Handle audio upload and command parsing
app.post("/api/voice", upload.single("audio"), async (req, res) => {
  try {
    // 1. Get audio file
    let audioPath = req.file.path;
    // Ensure file has .webm extension for Whisper
    const webmPath = audioPath.endsWith(".webm")
      ? audioPath
      : audioPath + ".webm";
    fs.renameSync(audioPath, webmPath);
    audioPath = webmPath;

    // 2. Transcribe audio using OpenAI Whisper
    const transcript = await openai.audio.transcriptions.create({
      file: fs.createReadStream(audioPath),
      model: "whisper-1",
      response_format: "text",
      language: "en",
    });
    fs.unlinkSync(audioPath); // Clean up

    // Use a session ID from frontend (or fallback to a dummy value)
    const sessionId = req.headers["x-session-id"] || "default";
    const session = getSession(sessionId);

    // If we're in the middle of adding a user, collect info step by step
    if (session.step === "add_user") {
      // Collect missing info
      if (!session.user.firstName) {
        session.user.firstName = transcript.trim();
        res.json({ transcript, speakBack: "Please say last name." });
        return;
      } else if (!session.user.lastName) {
        session.user.lastName = transcript.trim();
        res.json({ transcript, speakBack: "Please say age." });
        return;
      } else if (!session.user.age) {
        session.user.age = transcript.trim();
        res.json({
          transcript,
          speakBack: `Add user ${session.user.firstName} ${session.user.lastName}, age ${session.user.age}? Say 'yes' to confirm.`,
        });
        return;
      } else if (!session.user.confirmed) {
        if (/yes|confirm|add/i.test(transcript.trim())) {
          session.user.confirmed = true;
          await usersCollection.insertOne({
            firstName: session.user.firstName,
            lastName: session.user.lastName,
            age: session.user.age,
          });
          res.json({
            transcript,
            speakBack: `User ${session.user.firstName} ${session.user.lastName} added.`,
          });
          sessions[sessionId] = { step: null, user: {} }; // Reset session
          return;
        } else {
          res.json({
            transcript,
            speakBack: "User not added. Say 'yes' to confirm or start over.",
          });
          return;
        }
      }
    }

    // 3. Parse command using OpenAI GPT
    const gptPrompt = `You are an assistant that converts natural language commands into JSON for MongoDB CRUD operations on a 'users' collection.\n\nCommands:\n- Add user: If any field (first name, last name, age) is missing, set it to null and do not guess.\n- Get user: return details by name.\n- Update user: update details.\n- Delete user: delete by name.\n\nInput: ${transcript}\nOutput: JSON with action (add|get|update|delete), and relevant fields.\nExample for missing fields: {"action":"add","firstName":null,"lastName":null,"age":null}`;
    const gptRes = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: gptPrompt }],
      temperature: 0.2,
    });
    // Remove Markdown code block markers if present
    let gptContent = gptRes.choices[0].message.content.trim();
    console.log("GPT raw response:", gptContent); // Debug log
    if (gptContent.startsWith("```")) {
      gptContent = gptContent
        .replace(/^```[a-zA-Z]*\s*/, "")
        .replace(/```$/, "")
        .trim();
    }
    let commandJson;
    try {
      commandJson = JSON.parse(gptContent);
    } catch (e) {
      console.error("GPT response not valid JSON:", gptContent);
      throw new Error("GPT response not valid JSON");
    }

    // 4. Perform MongoDB operation
    let result, speakBack;
    switch (commandJson.action) {
      case "add":
        // Start add user flow if info is missing
        if (
          !commandJson.firstName ||
          !commandJson.lastName ||
          !commandJson.age
        ) {
          session.step = "add_user";
          session.user = {};
          speakBack = "Please say first name.";
          result = null;
        } else {
          await usersCollection.insertOne({
            firstName: commandJson.firstName,
            lastName: commandJson.lastName,
            age: commandJson.age,
          });
          speakBack = `User ${commandJson.firstName} ${commandJson.lastName} added.`;
          result = { success: true };
        }
        break;
      case "get":
        // Build case-insensitive query
        let query = {};
        if (commandJson.firstName)
          query.firstName = {
            $regex: `^${commandJson.firstName}$`,
            $options: "i",
          };
        if (commandJson.lastName)
          query.lastName = {
            $regex: `^${commandJson.lastName}$`,
            $options: "i",
          };
        const users = await usersCollection.find(query).toArray();
        if (users.length > 0) {
          speakBack = `Found ${users.length} user(s).`;
          result = users;
        } else {
          speakBack = "User not found.";
          result = null;
        }
        break;
      case "update":
        const updateRes = await usersCollection.updateOne(
          { firstName: commandJson.firstName, lastName: commandJson.lastName },
          { $set: commandJson.updateFields }
        );
        speakBack = updateRes.modifiedCount
          ? "User updated."
          : "User not found or not updated.";
        result = updateRes;
        break;
      case "delete":
        // Build query based on available fields
        let delQuery = {};
        if (commandJson.firstName) delQuery.firstName = commandJson.firstName;
        if (commandJson.lastName) delQuery.lastName = commandJson.lastName;
        const deleteRes = await usersCollection.deleteOne(delQuery);
        speakBack = deleteRes.deletedCount
          ? "User deleted."
          : "User not found.";
        result = deleteRes;
        break;
      default:
        speakBack = "Unknown command.";
        result = null;
    }

    res.json({ transcript, command: commandJson, result, speakBack });
  } catch (err) {
    console.error("Error:", err);
    res.status(500).json({ error: "Processing failed", details: err.message });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

// Comments:
// - Replace OPENAI_API_KEY and MONGO_URI in .env before running.
// - Whisper model requires paid OpenAI API access.
// - For production, add error handling and authentication.
