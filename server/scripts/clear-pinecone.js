/**
 * Delete ALL vectors from the Pinecone index (default namespace).
 * Meal suggestions return nothing until the index is refilled with
 * `node scripts/embed-to-pinecone.js` — which already replaces old records
 * on its own, so this script is only needed to start completely empty.
 *
 * Usage: node scripts/clear-pinecone.js
 */

import { Pinecone } from "@pinecone-database/pinecone";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });

const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
const index = pinecone.index(process.env.PINECONE_INDEX || "hain-recipes");

console.log("Deleting ALL vectors from hain-recipes index...");
await index.deleteAll();
console.log("Done — index is now empty.");
