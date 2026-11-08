# MongoDB Atlas setup

Every team member uses **their own free Atlas cluster**, so nobody depends on anybody else's database or connection
string, and nobody can overwrite anybody's test data. Do this once, each member for themselves.

## Create your cluster

1. Create a free account at https://www.mongodb.com/atlas, then create a project and a **free (M0) cluster** in it.
2. **Database Access** -> add a database user with a password. Prefer letters and numbers only; if the password has special characters (`@ : / ?`), they must be URL-encoded in the connection string.
3. **Network Access** -> add your IP address (**Add Current IP Address**). If your IP changes often (home, university, mobile hotspot) you can allow access from anywhere (`0.0.0.0/0`) while developing. Never do this with real data.
4. Click **Connect -> Drivers** and copy the connection string. It looks like
   `mongodb+srv://<db-user>:<db-password>@<cluster-host>/?retryWrites=true&w=majority`.

## Connect the project

1. `cp server/.env.example server/.env` (on Windows PowerShell: `Copy-Item server/.env.example server/.env`).
2. Set `MONGODB_URI` in `server/.env` to your connection string, with your user and password filled in and a database name before the `?`, for example `.../uss?retryWrites=true&w=majority`. The database does not need to exist: MongoDB creates it on first use. Because the cluster is yours alone, any name is fine.
3. Never commit `server/.env`, and never share your connection string or password in the repository, the pull requests or the group chat.
4. Run `npm run seed` once to create the test accounts and sample data in your database (safe to run again), then `npm run dev`. The console must print `MongoDB connected`, and http://localhost:5173 must show "Database: connected".

## Your data is yours alone

- Your cluster is separate from your teammates', so you do not see their data and they do not see yours. Everything a feature needs to be tried must come from the seed scripts in `server/seeds/` (`npm run seed`), so that every member, and the evaluation laptop, can recreate the same data.
- `npm run seed:reset` (in `server/`) drops the whole database named in your `MONGODB_URI` before seeding. Use it only on your own database.
- A free (M0) cluster has limited storage and can be paused after a long period without use. If the connection suddenly fails after a break, open the Atlas dashboard and resume the cluster.

## Problems

- `Authentication failed`: wrong user or password, or special characters not URL-encoded.
- `IP not whitelisted` / timeout: your current IP is not in Network Access (it changes when you change network).
- `querySrv ECONNREFUSED` or DNS errors: your network blocks SRV lookups. Try another network or change your DNS to 8.8.8.8, or use the non-SRV ("standard") connection string that Atlas offers under the driver options.
- `MongoDB connected` never appears and there is no error: check that `MONGODB_URI` in `server/.env` has no `<` or `>` left in it and no spaces.

## Evaluation

The project is evaluated on one laptop and no code or database edits are allowed during the evaluation. The evaluation laptop must use a dedicated evaluation database that is prepared beforehand, for example a database named `uss_eval` on the Scrum Master's cluster: run `npm run seed` against it from the `main` branch, try every requirement on that laptop, and do not change it afterwards.
