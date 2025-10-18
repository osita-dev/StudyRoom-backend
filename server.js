// server.js
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import http from "http";

dotenv.config();
const app = express();
const server = http.createServer(app);

// === Middlewares ===
app.use(cors());
app.use(express.json());

// === MongoDB Connection ===
mongoose
    .connect(process.env.MONGO_URI)
    .then(() => console.log("✅ MongoDB Connected"))
    .catch((err) => console.error("❌ Mongo Error:", err));

// === User Schema & Model ===
const userSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    email: { type: String },
});

const User = mongoose.model("User", userSchema);

// // ✅ Schema
const roomSchema = new mongoose.Schema({
    roomName: String,
    roomId: String,
    createdBy: String,
    members: [
        {
            userId: String,
            username: String,
            joinedAt: { type: Date, default: Date.now },
        },
    ],
    createdAt: { type: Date, default: Date.now, expires: 3600 },
});

const Room = mongoose.model("Room", roomSchema);

// ✅ Create room
app.post("/api/room/create", async (req, res) => {
    const { roomName, createdBy, username } = req.body;
    if (!roomName) return res.status(400).json({ message: "Room name required" });

    const roomId = roomName.toLowerCase().replace(/\s+/g, "-");
    const exists = await Room.findOne({ roomId });
    if (exists) return res.status(400).json({ message: "Room already exists" });

    const newRoom = new Room({
        roomName,
        roomId,
        createdBy,
        members: [{ userId: createdBy, username }],
    });
    await newRoom.save();

    res.json({ success: true, roomId });
});

// ✅ Join room
app.post("/api/room/join", async (req, res) => {
    const { roomId, userId, username } = req.body;
    if (!roomId || !userId)
        return res.status(400).json({ message: "Room ID and user required" });

    const room = await Room.findOne({ roomId });
    if (!room) return res.status(404).json({ message: "Room not found" });

    const exists = room.members.some((m) => m.userId === userId);
    if (!exists) {
        room.members.push({ userId, username });
        await room.save();
    }

    res.json({ success: true, room });
});

// ✅ Get room info
app.get("/api/room/:roomId", async (req, res) => {
    const room = await Room.findOne({ roomId: req.params.roomId });
    if (!room) return res.status(404).json({ message: "Room not found" });
    res.json(room);
});

// ✅ Socket.io setup
const io = new Server(server, {
  cors: {
    origin: "http://localhost:3000", // ✅ Your frontend address
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// GET /api/rooms/:roomId
app.get("/api/rooms/:roomId", async (req, res) => {
  const room = await Room.findOne({ roomId: req.params.roomId });
  res.json(room);
});


const activeUsers = {}; // { roomId: [user objects] }

io.on("connection", (socket) => {
    console.log("🟢 connected:", socket.id);

    socket.on("join-room", ({ roomId, userId, username }) => {
  console.log(`⚡ join-room event received from ${username} (${userId})`);
  socket.join(roomId);

  if (!activeUsers[roomId]) activeUsers[roomId] = [];
  const already = activeUsers[roomId].some((u) => u.userId === userId);
  if (!already) activeUsers[roomId].push({ userId, username });

  console.log("Active users in", roomId, activeUsers[roomId]);
  io.to(roomId).emit("room-update", activeUsers[roomId]);
});


    socket.on("leave-room", ({ roomId, userId }) => {
        socket.leave(roomId);
        if (activeUsers[roomId]) {
            activeUsers[roomId] = activeUsers[roomId].filter((u) => u.userId !== userId);
            io.to(roomId).emit("room-update", activeUsers[roomId]);
        }
    });

    socket.on("disconnect", () => {
        console.log("🔴", socket.id, "disconnected");
    });
});

// === Signup Route ===
app.post("/api/auth/signup", async (req, res) => {
    try {
        const { username, password, email } = req.body;
        if (!username || !password)
            return res.status(400).json({ message: "All fields required" });

        const existing = await User.findOne({ username });
        if (existing)
            return res.status(400).json({ message: "Username already exists" });

        const hashed = await bcrypt.hash(password, 10);
        const user = new User({ username, password: hashed, email });
        await user.save();

        const token = jwt.sign({ id: user._id }, "secretkey");
        res.json({ token, username: user.username });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Server error" });
    }
});

// === Login Route ===
app.post("/api/auth/login", async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username });
        if (!user) return res.status(400).json({ message: "User not found" });

        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(400).json({ message: "Invalid password" });

        const token = jwt.sign({ id: user._id }, "secretkey");
        res.json({ token, username: user.username });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Server error" });
    }
});

// === Test Route ===
app.get("/api/auth/test", (req, res) => {
    res.json({ message: "Auth API working fine ✅" });
});

// === Start Server ===
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
