import { wipeAll, DB_PATH } from "../server/db.js";

wipeAll();
console.log(`Wiped shooters, courses, rounds, and uploads. Database: ${DB_PATH}`);
