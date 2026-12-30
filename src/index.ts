import { listen } from "@colyseus/tools";

import app from "./app.config.js";
import { declareAll } from "./bloxity.js";
import { connectDb } from "./db.js";
import { installRoomReporter } from "./legion-room-reporter.js";

// Both degrade instead of throwing: no database = nothing is kept, no Bloxity = no boards.
await connectDb();
void declareAll();

// Listens on PORT (or 2567).
await listen(app);
installRoomReporter();
