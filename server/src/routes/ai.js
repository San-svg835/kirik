import { Router } from 'express';
import { answerMatchQuestion } from '../services/askMatch.js';

const router = Router();

// POST /api/matches/:id/ask — Body { question }; returns { "answer": "..." }
router.post('/:id/ask', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const question = String(req.body?.question || '').trim();

    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }
    if (question.length > 300) {
      return res.status(400).json({ error: 'Question must be 300 characters or fewer' });
    }

    const result = await answerMatchQuestion(matchId, question);
    return res.json({ answer: result.answer });
  } catch (err) {
    next(err);
  }
});

export default router;
