import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { buildApiRouter } from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import advisorRoutes from './routes/advisor.routes.js';

const app = express();

app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(express.json());
if (!env.isTest) app.use(morgan('dev'));

app.use('/api', await buildApiRouter());

// Mount advisor routes BEFORE the 404 handler and match the correct prefix (/advisors)
app.use('/api/advisors', advisorRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;