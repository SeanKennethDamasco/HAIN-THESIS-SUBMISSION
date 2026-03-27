import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth";
import statsRoutes from "./routes/stats";
import usersRoutes from "./routes/users";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(
  cors({
    origin: [
      process.env.FRONTEND_URL || "https://hainadmin.vercel.app",
      "http://localhost:5173",
      "http://localhost:5174",
    ],
  }),
);
app.use(express.json());

app.use("/api", authRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/users", usersRoutes);

app.get("/health", (_, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
