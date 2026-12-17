// Dedicated Vercel Function entrypoint for the private administration panel.
// Import the admin source directly so Vercel never resolves the Discord bot entrypoint.
export { default } from "../src/admin/server.js";
