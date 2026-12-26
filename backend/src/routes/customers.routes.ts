import { Router } from 'express';
import { getCustomers } from '../controllers/customers.controller';
import { jwtAuth } from '../middleware/auth';

export const customerRoutes = Router();
customerRoutes.use(jwtAuth);
customerRoutes.get('/', getCustomers);
