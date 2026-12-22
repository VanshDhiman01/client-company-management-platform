import * as aiAgentService from '../services/aiAgent.service.js';

export const chatWithAgent = async (req, res, next) => {
  try {
    const { message, threadId } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Message is required' });
    }

    const io = req.app.get('io');
    const result = await aiAgentService.chat({
      message: message.trim(),
      threadId,
      adminUser: req.user,
      io
    });

    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};

export const approveAgentAction = async (req, res, next) => {
  try {
    const { threadId, decision, updatedPayload } = req.body;
    if (!threadId) {
      return res.status(400).json({ success: false, message: 'threadId is required' });
    }
    if (!['approve', 'cancel'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'decision must be approve or cancel' });
    }

    const io = req.app.get('io');
    const result = await aiAgentService.approve({
      threadId,
      decision,
      updatedPayload,
      adminUser: req.user,
      io
    });

    res.status(200).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
};
