# MongoDB Atlas setup

Do the "one person" part once. Every member does the "each member" part.

## One person (Scrum Master)
1. Create a free account at https://www.mongodb.com/atlas and create a **free (M0) cluster**.
2. **Database Access** -> add a database user with a password. Prefer letters and numbers only; if the password has special characters (`@ : / ?`), they must be URL-encoded in the connection string.
3. **Network Access** -> add IP addresses. For team development, allow access from anywhere (`0.0.0.0/0`). Remove or tighten this after the project is graded.
4. Share the connection details (host and the user/password) with the team privately, not in the repository.

## Each member
1. In Atlas click **Connect -> Drivers** and copy the connection string, or use the shared one.
2. `cp server/.env.example server/.env` and set `MONGODB_URI`.
3. **End the connection string with your own database name**, for example `.../uss_khalid?retryWrites=true&w=majority`.
   Everyone on the same cluster but with a different database name means nobody overwrites anybody's test data.
4. Run `npm run dev`. The console must print `MongoDB connected`, and http://localhost:5173 must show "Database: connected".

## Problems
- `Authentication failed`: wrong user or password, or special characters not URL-encoded.
- `IP not whitelisted` / timeout: your IP is not in Network Access.
- `querySrv ECONNREFUSED` or DNS errors: your network blocks SRV lookups. Try another network or change your DNS to 8.8.8.8, or use the non-SRV ("standard") connection string that Atlas offers under the driver options.

## Evaluation
The project is evaluated on one laptop and no code or database edits are allowed during the evaluation, so prepare
a dedicated evaluation database (for example `uss_eval`) with all required data beforehand, and test that laptop against it.
