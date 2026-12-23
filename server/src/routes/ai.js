import { Router } from 'express';
import { answerMatchQuestion } from '../services/askMatch.js';
import { InningsSummary } from '../models/InningsSummary.js';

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

// GET /api/matches/:id/summaries — stored innings summaries with 3 highlights (G2)
router.get('/:id/summaries', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const docs = await InningsSummary.find({ matchId })
      .sort({ cycleId: -1, innings: -1 })
      .limit(10);

    return res.json({
      summaries: docs.map((d) =>
        typeof d.toPublicJSON === 'function'
          ? d.toPublicJSON()
          : {
              type: 'innings_summary',
              id: String(d._id),
              matchId: d.matchId,
              cycleId: d.cycleId,
              innings: d.innings,
              battingTeam: d.battingTeam,
              bowlingTeam: d.bowlingTeam,
              runs: d.runs,
              wickets: d.wickets,
              overs: d.overs,
              runRate: d.runRate,
              summary: d.summary,
              highlights: d.highlights,
              source: d.source,
              createdAt: d.createdAt,
            }
      ),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
