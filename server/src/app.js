import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { buildApiRouter } from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

app.use(helmet());
// Content-Disposition is exposed so the client can read a download's file name (REQ-094 receipt PDFs).
app.use(cors({ origin: env.clientUrl, credentials: true, exposedHeaders: ['Content-Disposition'] }));
app.use(express.json());
if (!env.isTest) app.use(morgan('dev'));

app.use('/api', await buildApiRouter());

app.use(notFound);
app.use(errorHandler);

export default app;