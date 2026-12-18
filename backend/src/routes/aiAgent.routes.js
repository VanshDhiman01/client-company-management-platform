import { Router } from 'express';
import * as aiAgentController from '../controllers/aiAgent.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/role.middleware.js';

const router = Router();

router.post('/chat', authenticateToken, authorizeRoles('ADMIN'), aiAgentController.chatWithAgent);
router.post('/approve', authenticateToken, authorizeRoles('ADMIN'), aiAgentController.approveAgentAction);

export default router;
