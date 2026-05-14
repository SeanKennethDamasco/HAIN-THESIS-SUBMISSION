/**
 * Delete ALL vectors from the Pinecone index (default namespace),
 * then re-embed from HainDataset.xlsx with full metadata.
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
