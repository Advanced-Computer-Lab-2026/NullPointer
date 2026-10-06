import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { buildApiRouter } from './routes/index.js';
import { errorHandler } from './middleware/errorHandler.js';
import { ApiError } from './utils/ApiError.js';

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

const apiRouter = await buildApiRouter();
app.use('/api', apiRouter);

app.use((req, res, next) => {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
});

app.use(errorHandler);

export default app;