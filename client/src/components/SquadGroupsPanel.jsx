import { useEffect, useState } from 'react';
import { LogOut, Plus, Search, Send, Trash2, Users } from 'lucide-react';
import { api } from '../services/api.js';

export function SquadGroupsPanel({ user }) {
  const [subTab, setSubTab] = useState('browse');
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState([]);
  const [activeGroup, setActiveGroup] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgText, setMsgText] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [error, setError] = useState('');

  async function loadGroups(q = '') {
    try {
      const res = await api.groups(q);
      setGroups(res.groups || []);
    } catch (err) {
      setError(err.message || 'Could not load groups');
    }
  }

  useEffect(() => {
    if (user) loadGroups(query);
  }, [user, query]);

  async function openGroup(group) {
    setActiveGroup(group);
    setSubTab('details');
    try {
      const res = await api.groupMessages(group.id);
      setMessages(res.messages || []);
    } catch {
      setMessages([]);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    setError('');
    try {
      const res = await api.createGroup({ name: newName.trim(), description: newDesc.trim() });
      setNewName('');
      setNewDesc('');
      await loadGroups(query);
      if (res.group) openGroup(res.group);
    } catch (err) {
      setError(err.message || 'Could not create group');
    }
  }

  async function handleJoin(id) {
    setError('');
    try {
      const res = await api.joinGroup(id);
      await loadGroups(query);
      if (res.group) openGroup(res.group);
    } catch (err) {
      setError(err.message || 'Could not join group');
    }
  }

  async function handleLeave(group) {
    if (
      group.memberCount === 1 &&
      !window.confirm('You are the last member. Leaving will delete this group and its messages. Continue?')
    ) {
      return;
    }

    setError('');
    try {
      await api.leaveGroup(group.id);
      await loadGroups(query);
      setActiveGroup(null);
      setSubTab('mine');
    } catch (err) {
      setError(err.message || 'Could not leave group');
    }
  }

  async function handleRemoveMember(groupId, userId) {
    setError('');
    try {
      const res = await api.removeGroupMember(groupId, userId);
      if (res.group) setActiveGroup(res.group);
      await loadGroups(query);
    } catch (err) {
      setError(err.message || 'Could not remove member');
    }
  }

  async function handleSendMsg(e) {
    e.preventDefault();
    if (!activeGroup || !msgText.trim()) return;
    try {
      const res = await api.sendGroupMessage(activeGroup.id, msgText.trim());
      if (res.message) setMessages((prev) => [...prev, res.message]);
      setMsgText('');
    } catch (err) {
      setError(err.message || 'Could not send message');
    }
  }

  const myGroups = groups.filter((g) => g.isMember);

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Squad Zone Groups">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h3 className="text-base font-bold text-kb-text">Fan Groups</h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'browse', label: 'Join Groups' },
            { id: 'mine', label: `My Groups (${myGroups.length})` },
            { id: 'create', label: '+ Create Group' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                subTab === t.id
                  ? 'bg-kb-primary text-kb-primary-fg'
                  : 'border border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-kb-danger">
          {error}
        </p>
      )}

      {(subTab === 'browse' || subTab === 'mine') && (
        <div className="space-y-3">
          {subTab === 'browse' && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-kb-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search cricket fan groups..."
                className="kb-input py-1.5 pl-9 text-xs"
              />
            </div>
          )}

          {(subTab === 'mine' ? myGroups : groups).length === 0 ? (
            <p className="rounded-xl border border-kb-border bg-kb-surface p-4 text-center text-xs text-kb-muted">
              {subTab === 'mine'
                ? 'You have not joined any groups yet.'
                : 'No groups found. Create the first cricket fan group!'}
            </p>
          ) : (
            <ul className="space-y-2">
              {(subTab === 'mine' ? myGroups : groups).map((g) => (
                <li
                  key={g.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-kb-text">{g.name}</p>
                    <p className="truncate text-[11px] text-kb-muted">
                      {g.description || 'Cricket fan group'} · {g.memberCount} member{g.memberCount === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {g.isMember ? (
                      <button
                        type="button"
                        onClick={() => openGroup(g)}
                        className="kb-btn-secondary px-3 py-1 text-xs"
                      >
                        Open
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleJoin(g.id)}
                        className="kb-btn-primary px-3 py-1 text-xs"
                      >
                        Join
                      </button>
                    )}
                    {g.isMember && subTab === 'mine' && (
                      <button
                        type="button"
                        aria-label={`Leave ${g.name}`}
                        onClick={() => handleLeave(g)}
                        className="kb-btn-secondary px-2.5 py-1 text-[11px] text-kb-danger"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Leave Group
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {subTab === 'create' && (
        <form onSubmit={handleCreate} className="space-y-3">
          <input
            type="text"
            required
            minLength={2}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Group name (e.g. India Blue Army)"
            className="kb-input text-xs"
          />
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Description..."
            className="kb-input text-xs"
          />
          <button type="submit" className="kb-btn-primary w-full text-xs">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Create Group (You become Admin)
          </button>
        </form>
      )}

      {subTab === 'details' && activeGroup && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
            <div>
              <p className="font-bold text-kb-text">{activeGroup.name}</p>
              <p className="text-kb-muted">
                Admin: {activeGroup.adminName} · {activeGroup.memberCount} members
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleLeave(activeGroup)}
                className="kb-btn-secondary px-2.5 py-1 text-[11px] text-kb-danger"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Leave Group
              </button>
              <button
                type="button"
                onClick={() => setSubTab('browse')}
                className="kb-btn-secondary px-2.5 py-1 text-[11px]"
              >
                Back
              </button>
            </div>
          </div>

          {activeGroup.isAdmin && activeGroup.members?.length > 1 && (
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
              <p className="mb-1.5 font-semibold text-kb-primary">Group Admin: Members</p>
              <div className="flex flex-wrap gap-1.5">
                {activeGroup.members
                  .filter((m) => m.userId !== activeGroup.adminId)
                  .map((m) => (
                    <span
                      key={m.userId}
                      className="inline-flex items-center gap-1 rounded-lg border border-kb-border bg-kb-card px-2 py-0.5 text-[11px]"
                    >
                      {m.name}
                      <button
                        type="button"
                        aria-label={`Remove ${m.name}`}
                        onClick={() => handleRemoveMember(activeGroup.id, m.userId)}
                        className="text-kb-danger hover:opacity-80"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
              </div>
            </div>
          )}

          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
            {messages.length === 0 ? (
              <p className="text-center text-kb-muted">No group messages yet.</p>
            ) : (
              messages.map((m) => (
                <div key={m.id}>
                  <strong className="text-kb-primary">{m.userName}:</strong>{' '}
                  <span className="text-kb-text">{m.text}</span>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleSendMsg} className="flex gap-2">
            <input
              type="text"
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              placeholder="Message your group..."
              className="kb-input flex-1 py-1.5 text-xs"
            />
            <button type="submit" className="kb-btn-primary px-3 py-1.5 text-xs">
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
