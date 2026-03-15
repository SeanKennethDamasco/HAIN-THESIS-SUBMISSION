import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../db/neon";

const router = Router();

router.post("/login", async (req: Request, res: Response) => {
  const { email, password } = req.body;

  try {
    const result = await pool.query("SELECT * FROM admins WHERE email = $1", [
      email,
    ]);

    const admin = result.rows[0];

    if (!admin) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    const isMatch = await bcrypt.compare(password, admin.password_hash);

    if (!isMatch) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    // Update last_login
    await pool.query("UPDATE admins SET last_login = NOW() WHERE id = $1", [
      admin.id,
    ]);

    // I-fetch ang updated last_login
    const updated = await pool.query(
      "SELECT last_login FROM admins WHERE id = $1",
      [admin.id],
    );

    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
        first_name: admin.first_name,
        last_name: admin.last_name,
        middle_name: admin.middle_name,
        role: admin.role,
        profile_picture: admin.profile_picture,
        last_login: updated.rows[0].last_login,
      },
      process.env.JWT_SECRET!,
      { expiresIn: "8h" },
    );

    res.json({ token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
