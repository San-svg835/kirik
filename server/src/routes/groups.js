import { Router } from 'express';
import { Group } from '../models/Group.js';
import { GroupMessage } from '../models/GroupMessage.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// GET /api/groups?q=... — list/search fan groups
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const docs = await Group.find({}).sort({ createdAt: -1 }).limit(50);
    const filtered = q
      ? docs.filter(
          (g) =>
            g.name.toLowerCase().includes(q) ||
            (g.description || '').toLowerCase().includes(q)
        )
      : docs;
    return res.json({
      groups: filtered.map((g) => g.toPublicJSON(req.user._id)),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups — create a group (creator becomes group admin & first member)
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const imageUrl = String(req.body?.imageUrl || '').trim();

    if (name.length < 2) {
      return res.status(400).json({ error: 'Group name must be at least 2 characters' });
    }

    const group = await Group.create({
      name,
      description,
      imageUrl,
      adminId: req.user._id,
      adminName: req.user.name,
      members: [{ userId: req.user._id, name: req.user.name }],
    });

    return res.status(201).json({ group: group.toPublicJSON(req.user._id) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/groups/:id — group admin updates name/description
router.patch('/:id', requireAuth, async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    if (String(group.adminId) !== String(req.user._id)) {
      return res.status(403).json({ error: 'Only the group admin can edit this group' });
    }
    if (req.body?.name !== undefined) {
      const n = String(req.body.name).trim();
      if (n.length < 2) return res.status(400).json({ error: 'Group name too short' });
      group.name = n;
    }
    if (req.body?.description !== undefined) {
      group.description = String(req.body.description).trim();
    }
    await group.save();
    return res.json({ group: group.toPublicJSON(req.user._id) });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups/:id/join — join a group
router.post('/:id/join', requireAuth, async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    const already = group.members.some((m) => String(m.userId) === String(req.user._id));
    if (!already) {
      group.members.push({ userId: req.user._id, name: req.user.name });
      await group.save();
    }
    return res.json({ group: group.toPublicJSON(req.user._id) });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups/:id/leave — leave a group
router.post('/:id/leave', requireAuth, async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    const isMember = group.members.some((m) => String(m.userId) === String(req.user._id));
    if (!isMember) return res.status(400).json({ error: 'You are not a member of this group' });

    const remainingMembers = group.members.filter(
      (m) => String(m.userId) !== String(req.user._id)
    );
    if (remainingMembers.length === 0) {
      await GroupMessage.deleteMany({ groupId: group._id });
      await group.deleteOne();
      return res.json({ group: null, deleted: true });
    }

    if (String(group.adminId) === String(req.user._id)) {
      group.adminId = remainingMembers[0].userId;
      group.adminName = remainingMembers[0].name;
    }
    group.members = remainingMembers;
    await group.save();
    return res.json({ group: group.toPublicJSON(req.user._id) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/groups/:id/members/:userId — group admin removes a member
router.delete('/:id/members/:userId', requireAuth, async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    if (String(group.adminId) !== String(req.user._id)) {
      return res.status(403).json({ error: 'Only the group admin can remove members' });
    }
    if (String(group.adminId) === String(req.params.userId)) {
      return res.status(400).json({ error: 'Group admin cannot remove themselves' });
    }
    group.members = group.members.filter((m) => String(m.userId) !== String(req.params.userId));
    await group.save();
    return res.json({ group: group.toPublicJSON(req.user._id) });
  } catch (err) {
    next(err);
  }
});

// GET /api/groups/:id/messages — group chat history
router.get('/:id/messages', requireAuth, async (req, res, next) => {
  try {
    const docs = await GroupMessage.find({ groupId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50);
    return res.json({
      messages: docs.reverse().map((m) => m.toPublicJSON()),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups/:id/messages — send group chat message
router.post('/:id/messages', requireAuth, async (req, res, next) => {
  try {
    const group = await Group.findById(req.params.id);
    if (!group) return res.status(404).json({ error: 'Group not found' });
    const isMember = group.members.some((m) => String(m.userId) === String(req.user._id));
    if (!isMember) {
      return res.status(403).json({ error: 'Join this group to post messages' });
    }
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Message text is required' });

    const msg = await GroupMessage.create({
      groupId: group._id,
      userId: req.user._id,
      userName: req.user.name,
      text,
    });
    return res.status(201).json({ message: msg.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

export default router;
