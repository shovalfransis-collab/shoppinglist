// Server-only: one MongoDB client per server instance, shared by the price reads (database
// price_portal, read-only) and list sync (database shoppinglist_app, read and write).
// It reads the secret MONGODB_URI, so never import this from a client component.

import { MongoClient } from "mongodb";

export class MissingDbError extends Error {
  constructor() {
    super("MONGODB_URI is not set");
  }
}

// Reused across requests (and across hot reloads in dev).
const globalForMongo = globalThis as unknown as { mongoClient?: Promise<MongoClient> };

export async function getClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new MissingDbError();
  // A failed connection (wrong password, network) must not stay cached, or every later request
  // on this server instance would fail too: forget it so the next request tries again.
  globalForMongo.mongoClient ??= new MongoClient(uri, { serverSelectionTimeoutMS: 10000 })
    .connect()
    .catch((err) => {
      globalForMongo.mongoClient = undefined;
      throw err;
    });
  return globalForMongo.mongoClient;
}

export const PRICE_DB = () => process.env.MONGODB_DB || "price_portal";
export const SYNC_DB = () => process.env.MONGODB_SYNC_DB || "shoppinglist_app";
