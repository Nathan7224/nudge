import { useState, useEffect, useCallback } from 'react';
import { supabase } from './supabaseClient';
import Auth, { cleanHandle } from './Auth';
import './App.css';

const TIME_TIERS = [
  { id: 'quick', label: 'Quick Run', time: '~10 min', points: 15 },
  { id: 'detour', label: 'Detour', time: '~30 min', points: 40 },
  { id: 'mission', label: 'Full Mission', time: '1+ hr', points: 100 },
];

const REQUEST_VERBS = [
  'Grab me',
  'Go to',
  'Pick up',
  'Help me with',
  'Come clutch with',
];

const SURPRISE_VERBS = [
  'Got you',
  'Went to',
  'Picked up',
  'Handled',
  'Surprised you with',
  'Covered',
];

const QUICK_PRESETS = [
  { label: '☕ Coffee', reqVerb: 'Grab me', surVerb: 'Got you', detail: 'an iced coffee', tier: 'quick' },
  { label: '🍔 Food', reqVerb: 'Pick up', surVerb: 'Picked up', detail: 'food on the way', tier: 'detour' },
  { label: '🚗 Ride', reqVerb: 'Help me with', surVerb: 'Handled', detail: 'a quick ride', tier: 'detour' },
  { label: '🛒 Groceries', reqVerb: 'Pick up', surVerb: 'Picked up', detail: 'a few groceries', tier: 'mission' },
];

const EXPIRATION_OPTIONS = [
  { id: 'now', label: 'Right now (1h)', hours: 1 },
  { id: 'today', label: 'Today (8h)', hours: 8 },
  { id: 'whenever', label: 'Whenever', hours: null },
];

const AVATAR_OPTIONS = ['🧑🏽‍💻', '👩🏽', '🧑🏻', '🧑🏽', '👩🏼', '🧔🏻', '👩🏾', '🧢', '🕶️', '🦊', '🐻'];

const GROUP_ICONS = ['🎯', '🏠', '👨‍👩‍👧‍👦', '🎓', '⛳', '🏋🏽', '🎮', '🚗'];

const BURST_SYMBOLS = [
  { char: '✦', color: '#00e5ff' },
  { char: '★', color: '#34d399' },
  { char: '⚡', color: '#ffffff' },
  { char: '✓', color: '#34d399' },
  { char: '•', color: '#ff4fd8' },
  { char: '✧', color: '#00e5ff' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const DECAY_DAYS = 14;

function getDecayedPoints(favors, myId, friendId, now) {
  return favors
    .filter((f) => {
      if (f.status !== 'passed') return false;
      const betweenUs =
        (f.from_user === myId && f.to_user === friendId) ||
        (f.from_user === friendId && f.to_user === myId);
      return betweenUs;
    })
    .reduce((sum, f) => {
      const base = f.locked_points > 0 ? f.locked_points : 20;
      const completedMs = f.completed_at ? new Date(f.completed_at).getTime() : now;
      const daysOld = Math.max(0, (now - completedMs) / DAY_MS);
      const decayFactor = Math.max(0.15, 1 - daysOld / DECAY_DAYS);
      return sum + Math.round(base * decayFactor);
    }, 0);
}

function getVibeState(points) {
  if (points >= 110) {
    return {
      emoji: '😍',
      anim: 'vibe-hearts',
      label: 'Adored',
      desc: 'You’ve been coming through nonstop lately.',
      color: '#ff4fd8',
      percent: 100,
    };
  }
  if (points >= 65) {
    return {
      emoji: '😊',
      anim: 'vibe-happy',
      label: 'Appreciated',
      desc: 'Solid streak of recent favors—good vibes.',
      color: '#00e5ff',
      percent: 78,
    };
  }
  if (points >= 30) {
    return {
      emoji: '🙂',
      anim: 'vibe-chill',
      label: 'All Good',
      desc: 'Steady energy. A surprise quest would level this up.',
      color: '#34d399',
      percent: 52,
    };
  }
  if (points >= 10) {
    return {
      emoji: '😐',
      anim: 'vibe-mid',
      label: 'Cooling Off',
      desc: 'Older favors are fading—drop a quick nudge soon.',
      color: '#9ca3af',
      percent: 30,
    };
  }
  return {
    emoji: '🥺',
    anim: 'vibe-low',
    label: 'Needs Some Love',
    desc: 'No recent quests logged. Surprise them with a coffee.',
    color: '#f87171',
    percent: 12,
  };
}

function formatTimeLeft(expiresAt, now) {
  if (!expiresAt) return null;
  const diffMin = Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 60000));
  if (diffMin === 0) return 'Expiring';
  if (diffMin < 60) return `${diffMin}m left`;
  return `${Math.ceil(diffMin / 60)}h left`;
}

function NudgeLogo() {
  return (
    <svg
      className="nudge-logo-svg"
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="32" height="32" rx="10" fill="#141622" stroke="#ff4fd8" strokeWidth="2" />
      <path d="M21 10.5C24.2 12 26 14.8 26 18C26 21.2 24.2 24 21 25.5" stroke="#00e5ff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="13.5" cy="18" r="4.5" fill="#ff4fd8" />
      <circle cx="20.5" cy="18" r="2" fill="#00e5ff" />
    </svg>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [myProfile, setMyProfile] = useState(null);
  const [profilesById, setProfilesById] = useState({});
  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [groups, setGroups] = useState([]);
  const [favors, setFavors] = useState([]);

  const [selectedKey, setSelectedKey] = useState(null); // 'grp:<id>' | 'fr:<uuid>'
  const [view, setView] = useState('home');
  const [questTab, setQuestTab] = useState('active');
  const [now, setNow] = useState(Date.now());

  const [banner, setBanner] = useState(null);
  const [burstParticles, setBurstParticles] = useState([]);

  // Quest Form State
  const [verb, setVerb] = useState(REQUEST_VERBS[0]);
  const [detail, setDetail] = useState('');
  const [location, setLocation] = useState('');
  const [showLocationInput, setShowLocationInput] = useState(false);
  const [selectedTier, setSelectedTier] = useState('quick');
  const [expirationId, setExpirationId] = useState('today');
  const [bountyGroupId, setBountyGroupId] = useState('');
  const [surpriseTargetId, setSurpriseTargetId] = useState('');
  const [requestPointsOnSurprise, setRequestPointsOnSurprise] = useState(true);
  const [formPhotoFile, setFormPhotoFile] = useState(null);
  const [formPhotoPreview, setFormPhotoPreview] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Profile Edit / Finish Profile Form State
  const [profName, setProfName] = useState('');
  const [profUsername, setProfUsername] = useState('');
  const [profFace, setProfFace] = useState('🧑🏽‍💻');

  // Add Friend by Username Form State
  const [friendHandle, setFriendHandle] = useState('');
  const [newFriendRole, setNewFriendRole] = useState('Friend');
  const [friendError, setFriendError] = useState('');
  const [submittingFriend, setSubmittingFriend] = useState(false);
  const [busyFriendshipId, setBusyFriendshipId] = useState(null);

  // Create Group Form State
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupIcon, setNewGroupIcon] = useState('👨‍👩‍👧‍👦');
  const [newGroupMembers, setNewGroupMembers] = useState([]);

  const showBanner = (text) => {
    setBanner(text);
    setTimeout(() => setBanner(null), 2600);
  };

  const triggerNeutralBurst = () => {
    const particles = Array.from({ length: 18 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 18 + (Math.random() - 0.5) * 0.3;
      const distance = 65 + Math.random() * 95;
      const sym = BURST_SYMBOLS[i % BURST_SYMBOLS.length];
      return {
        id: `${Date.now()}-${i}`,
        char: sym.char,
        color: sym.color,
        tx: `${Math.round(Math.cos(angle) * distance)}px`,
        ty: `${Math.round(Math.sin(angle) * distance - 20)}px`,
        rot: `${Math.round((Math.random() - 0.5) * 140)}deg`,
        scale: (0.8 + Math.random() * 0.65).toFixed(2),
        delay: `${(Math.random() * 0.1).toFixed(2)}s`,
      };
    });
    setBurstParticles(particles);
    setTimeout(() => setBurstParticles([]), 1000);
  };

  // Load all user data from Supabase
  const loadData = useCallback(async (userId) => {
    if (!userId) return;
    setLoadingData(true);

    try {
      const [profRes, frRes, grpRes, favRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('friendships').select('*').or(`user_id.eq.${userId},friend_id.eq.${userId}`),
        supabase.from('groups').select('*').order('id', { ascending: true }),
        supabase.from('favors').select('*').order('created_at', { ascending: false }),
      ]);

      const ownProfile = profRes.data || null;
      const rawFriendships = frRes.data || [];
      const rawGroups = grpRes.data || [];
      const rawFavors = favRes.data || [];

      let rawMembers = [];
      if (rawGroups.length > 0) {
        const { data: memData } = await supabase
          .from('group_members')
          .select('*')
          .in('group_id', rawGroups.map((g) => g.id));
        rawMembers = memData || [];
      }

      // Gather every profile ID we need (accepted friends, pending requests, group members, favors)
      const neededIds = new Set([userId]);
      rawFriendships.forEach((r) => {
        neededIds.add(r.user_id);
        neededIds.add(r.friend_id);
      });
      rawMembers.forEach((m) => neededIds.add(m.user_id));
      rawFavors.forEach((f) => {
        if (f.from_user) neededIds.add(f.from_user);
        if (f.to_user) neededIds.add(f.to_user);
      });

      const { data: allProfiles } = await supabase
        .from('profiles')
        .select('*')
        .in('id', [...neededIds]);

      const map = {};
      (allProfiles || []).forEach((p) => {
        map[p.id] = p;
      });

      // Only accepted rows appear in the crew strip
      const builtFriends = rawFriendships
        .filter((row) => row.status === 'accepted')
        .map((row) => {
          const otherId = row.user_id === userId ? row.friend_id : row.user_id;
          const profile = map[otherId];
          if (!profile) return null;
          return {
            friendshipId: row.id,
            id: profile.id,
            username: profile.username,
            name: profile.display_name,
            avatar: profile.avatar || '🧑🏽',
            role: row.role_label || 'Friend',
          };
        })
        .filter(Boolean);

      // Incoming friend requests waiting for me to accept or decline
      const builtIncoming = rawFriendships
        .filter((row) => row.status === 'pending' && row.friend_id === userId)
        .map((row) => {
          const profile = map[row.user_id];
          if (!profile) return null;
          return {
            friendshipId: row.id,
            id: profile.id,
            username: profile.username,
            name: profile.display_name,
            avatar: profile.avatar || '🧑🏽',
            role: row.role_label || 'Friend',
          };
        })
        .filter(Boolean);

      // Outgoing friend requests I sent that are still waiting
      const builtOutgoing = rawFriendships
        .filter((row) => row.status === 'pending' && row.user_id === userId)
        .map((row) => {
          const profile = map[row.friend_id];
          if (!profile) return null;
          return {
            friendshipId: row.id,
            id: profile.id,
            username: profile.username,
            name: profile.display_name,
            avatar: profile.avatar || '🧑🏽',
            role: row.role_label || 'Friend',
          };
        })
        .filter(Boolean);

      const builtGroups = rawGroups.map((g) => ({
        ...g,
        memberIds: rawMembers
          .filter((m) => m.group_id === g.id)
          .map((m) => m.user_id),
      }));

      setMyProfile(ownProfile);
      setProfilesById(map);
      setFriends(builtFriends);
      setIncomingRequests(builtIncoming);
      setOutgoingRequests(builtOutgoing);
      setGroups(builtGroups);
      setFavors(rawFavors);

      setSelectedKey((prev) => {
        if (prev?.startsWith('grp:')) {
          const id = Number(prev.slice(4));
          if (builtGroups.some((g) => g.id === id)) return prev;
        }
        if (prev?.startsWith('fr:')) {
          const id = prev.slice(3);
          if (builtFriends.some((f) => f.id === id)) return prev;
        }
        if (builtGroups.length > 0) return `grp:${builtGroups[0].id}`;
        if (builtFriends.length > 0) return `fr:${builtFriends[0].id}`;
        return null;
      });
    } catch {
      showBanner('Could not sync with Supabase');
    } finally {
      setLoadingData(false);
    }
  }, []);

  // Auth Session Listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
      if (data.session?.user?.id) {
        loadData(data.session.user.id);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (newSession?.user?.id) {
        loadData(newSession.user.id);
      } else {
        setMyProfile(null);
        setFriends([]);
        setIncomingRequests([]);
        setOutgoingRequests([]);
        setGroups([]);
        setFavors([]);
        setSelectedKey(null);
        setView('home');
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [loadData]);

  // Tick every 30s to auto-expire time-sensitive nudges
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Auth Gate
  if (!authReady) {
    return (
      <div className="app-shell">
        <p className="empty-state">Loading Nudge...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <Auth
        onAuthSuccess={(newSession) => {
          setSession(newSession);
          loadData(newSession.user.id);
        }}
      />
    );
  }

  const myId = session.user.id;

  // Fallback if an auth account exists without a profiles row yet
  if (!loadingData && !myProfile) {
    const handleFinishProfile = async (e) => {
      e.preventDefault();
      const handle = cleanHandle(profUsername);
      if (handle.length < 3) {
        showBanner('Username must be at least 3 chars');
        return;
      }
      const { data: inserted, error } = await supabase
        .from('profiles')
        .insert({
          id: myId,
          username: handle,
          display_name: profName.trim() || handle,
          avatar: profFace,
        })
        .select()
        .single();

      if (error) {
        console.error('Finish Setup error:', error);
        showBanner(
          error.code === '23505'
            ? 'Username or profile already exists'
            : error.message
        );
        return;
      }

      if (inserted) {
        setMyProfile(inserted);
      }
      await loadData(myId);
    };

    return (
      <div className="app-shell auth-shell">
        <div className="brand-lockup" style={{ marginBottom: 14 }}>
          <NudgeLogo />
          <h1>Finish Setup</h1>
        </div>
        <form className="composer-card" onSubmit={handleFinishProfile}>
          <label className="field-label" style={{ marginTop: 0 }}>Pick your avatar</label>
          <div className="emoji-picker-grid">
            {AVATAR_OPTIONS.map((em) => (
              <button
                key={em}
                type="button"
                className={`emoji-opt ${profFace === em ? 'selected' : ''}`}
                onClick={() => setProfFace(em)}
              >
                {em}
              </button>
            ))}
          </div>
          <label className="field-label">Unique Username</label>
          <input
            type="text"
            className="favor-input"
            placeholder="nathan_p"
            value={profUsername}
            onChange={(e) => setProfUsername(cleanHandle(e.target.value))}
            required
          />
          <label className="field-label">Display Name</label>
          <input
            type="text"
            className="favor-input"
            placeholder="Nathan"
            value={profName}
            onChange={(e) => setProfName(e.target.value)}
            required
          />
          {banner && <div className="auth-error">{banner}</div>}
          <button type="submit" className="send-btn" style={{ marginTop: 16 }}>
            Save & Enter Nudge
          </button>
          <button
            type="button"
            className="btn-logout"
            onClick={() => supabase.auth.signOut()}
          >
            Log Out
          </button>
        </form>
      </div>
    );
  }

  const isGroupView = Boolean(selectedKey?.startsWith('grp:'));
  const selectedGroup = isGroupView
    ? groups.find((g) => g.id === Number(selectedKey.slice(4)))
    : null;
  const selectedFriend =
    !isGroupView && selectedKey?.startsWith('fr:')
      ? friends.find((f) => f.id === selectedKey.slice(3))
      : null;

  const getName = (id) => {
    if (!id) return '';
    if (id === myId) return myProfile?.display_name || 'You';
    return profilesById[id]?.display_name || 'Friend';
  };

  // --- Profile, Friend Request & Group Handlers ---
  const openProfileView = () => {
    setProfName(myProfile?.display_name || '');
    setProfFace(myProfile?.avatar || '🧑🏽‍💻');
    setView('profile');
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const trimmed = profName.trim();
    if (!trimmed) return;
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: trimmed, avatar: profFace })
      .eq('id', myId);
    if (error) {
      showBanner(error.message);
      return;
    }
    setView('home');
    await loadData(myId);
    showBanner('Profile saved');
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const handleAddFriend = async (e) => {
    e.preventDefault();
    if (submittingFriend) return;
    setFriendError('');
    const handle = cleanHandle(friendHandle);
    if (!handle) return;

    if (handle === myProfile?.username?.toLowerCase()) {
      setFriendError('That is your own username.');
      return;
    }

    setSubmittingFriend(true);
    const { data: found, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('username', handle)
      .maybeSingle();

    if (error) {
      setSubmittingFriend(false);
      setFriendError(error.message);
      return;
    }
    if (!found) {
      setSubmittingFriend(false);
      setFriendError(`No user found with @${handle}. Have them sign up first!`);
      return;
    }
    if (friends.some((f) => f.id === found.id)) {
      setSubmittingFriend(false);
      setFriendError(`@${handle} is already in your crew.`);
      return;
    }
    if (incomingRequests.some((r) => r.id === found.id)) {
      setSubmittingFriend(false);
      setFriendError(`@${handle} already sent you a request — accept it on the home screen!`);
      return;
    }
    if (outgoingRequests.some((r) => r.id === found.id)) {
      setSubmittingFriend(false);
      setFriendError(`You already sent a friend request to @${handle}.`);
      return;
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('friendships')
      .insert({
        user_id: myId,
        friend_id: found.id,
        role_label: newFriendRole.trim() || 'Friend',
        status: 'pending',
      })
      .select();

    setSubmittingFriend(false);

    if (insertErr) {
      setFriendError(insertErr.message);
      return;
    }
    if (!inserted || inserted.length === 0) {
      setFriendError('Request blocked — verify your friendships RLS policies.');
      return;
    }

    setFriendHandle('');
    setNewFriendRole('Friend');
    setView('home');
    await loadData(myId);
    showBanner(`Request sent to @${found.username}`);
  };

  const handleAcceptFriend = async (req) => {
    setBusyFriendshipId(req.friendshipId);
    const { data, error } = await supabase
      .from('friendships')
      .update({ status: 'accepted' })
      .eq('id', req.friendshipId)
      .eq('friend_id', myId)
      .eq('status', 'pending')
      .select();
    setBusyFriendshipId(null);

    if (error) {
      showBanner(error.message);
      return;
    }
    if (!data || data.length === 0) {
      showBanner('Could not accept — check friendships RLS policies');
      return;
    }

    setSelectedKey(`fr:${req.id}`);
    setView('home');
    await loadData(myId);
    showBanner(`Added ${req.name} (@${req.username})`);
  };

  const handleRemoveFriendRequest = async (req, successMsg) => {
    setBusyFriendshipId(req.friendshipId);
    const { data, error } = await supabase
      .from('friendships')
      .delete()
      .eq('id', req.friendshipId)
      .select();
    setBusyFriendshipId(null);

    if (error) {
      showBanner(error.message);
      return;
    }
    if (!data || data.length === 0) {
      showBanner('Could not remove request — check friendships RLS policies');
      return;
    }

    await loadData(myId);
    showBanner(successMsg);
  };

  const toggleGroupMember = (id) => {
    setNewGroupMembers((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) return;

    const { data: newGrp, error } = await supabase
      .from('groups')
      .insert({ name: trimmed, icon: newGroupIcon, created_by: myId })
      .select()
      .single();

    if (error || !newGrp) {
      showBanner(error?.message || 'Could not create group');
      return;
    }

    const memberIds = [...new Set([myId, ...newGroupMembers])];
    const { error: memErr } = await supabase.from('group_members').insert(
      memberIds.map((uid) => ({ group_id: newGrp.id, user_id: uid }))
    );

    if (memErr) {
      showBanner(memErr.message);
      return;
    }

    setNewGroupName('');
    setNewGroupMembers([]);
    setSelectedKey(`grp:${newGrp.id}`);
    setView('home');
    await loadData(myId);
    showBanner(`Group "${trimmed}" created`);
  };

  // --- Photo Upload Helper (Supabase Storage) ---
  const uploadReceiptPhoto = async (file) => {
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `${myId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('receipts').upload(path, file);
    if (error) {
      throw error;
    }
    const { data } = supabase.storage.from('receipts').getPublicUrl(path);
    return data.publicUrl;
  };

  const handlePhotoSelect = async (e, favorId = null) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (favorId) {
      try {
        showBanner('Uploading receipt...');
        const url = await uploadReceiptPhoto(file);
        const { error } = await supabase
          .from('favors')
          .update({ photo_url: url })
          .eq('id', favorId);
        if (error) throw error;
        setFavors((prev) =>
          prev.map((f) => (f.id === favorId ? { ...f, photo_url: url } : f))
        );
        showBanner('Photo receipt saved');
      } catch {
        showBanner('Upload failed — verify the receipts bucket SQL ran');
      }
    } else {
      setFormPhotoFile(file);
      setFormPhotoPreview(URL.createObjectURL(file));
    }
  };

  // --- Quest Handlers ---
  const openQuestMode = (mode) => {
    setView(mode);
    setVerb(mode === 'request' ? REQUEST_VERBS[0] : SURPRISE_VERBS[0]);
    setDetail('');
    setLocation('');
    setShowLocationInput(false);
    setSelectedTier('quick');
    setExpirationId('today');
    setBountyGroupId(mode === 'request' && selectedGroup ? String(selectedGroup.id) : '');
    setSurpriseTargetId(selectedFriend ? selectedFriend.id : friends[0]?.id || '');
    setRequestPointsOnSurprise(true);
    setFormPhotoFile(null);
    setFormPhotoPreview(null);
  };

  const applyPreset = (preset) => {
    setVerb(view === 'request' ? preset.reqVerb : preset.surVerb);
    setDetail(preset.detail);
    setSelectedTier(preset.tier);
  };

  const handleSubmitQuest = async (e) => {
    e.preventDefault();
    if (!detail.trim() || submitting) return;

    const tier = TIME_TIERS.find((t) => t.id === selectedTier);
    const exp = EXPIRATION_OPTIONS.find((x) => x.id === expirationId);
    const isSurprise = view === 'mark';
    const targetGroup =
      !isSurprise && isGroupView && bountyGroupId
        ? groups.find((g) => g.id === Number(bountyGroupId))
        : null;

    if (!targetGroup && !isSurprise && !selectedFriend) {
      showBanner('Add a friend first');
      return;
    }
    if (isSurprise && !surpriseTargetId) {
      showBanner('Add a friend first to log a surprise');
      return;
    }

    setSubmitting(true);
    let photoUrl = null;

    if (isSurprise && formPhotoFile) {
      try {
        photoUrl = await uploadReceiptPhoto(formPhotoFile);
      } catch {
        setSubmitting(false);
        showBanner('Photo upload failed — check receipts bucket');
        return;
      }
    }

    const points = isSurprise && !requestPointsOnSurprise ? 0 : tier.points;
    const expiresAt =
      !isSurprise && exp?.hours ? new Date(Date.now() + exp.hours * 3600000).toISOString() : null;

    const payload = {
      type: targetGroup ? 'bounty' : isSurprise ? 'surprise' : 'request',
      from_user: myId,
      to_user: targetGroup ? null : isSurprise ? surpriseTargetId : selectedFriend.id,
      group_id: targetGroup ? targetGroup.id : null,
      verb,
      detail: detail.trim(),
      location: showLocationInput && location.trim() ? location.trim() : null,
      tier_id: tier.id,
      locked_points: points,
      status: targetGroup ? 'bounty_open' : isSurprise ? 'surprise_pending' : 'pending',
      photo_url: photoUrl,
      expires_at: expiresAt,
    };

    const { error } = await supabase.from('favors').insert(payload);
    setSubmitting(false);

    if (error) {
      showBanner(error.message);
      return;
    }

    if (targetGroup) setSelectedKey(`grp:${targetGroup.id}`);
    setView('home');
    setQuestTab('active');
    await loadData(myId);
    showBanner(
      targetGroup
        ? `Posted to ${targetGroup.name}`
        : isSurprise
        ? `Surprise sent to ${getName(surpriseTargetId)}`
        : `Nudge sent to ${selectedFriend.name}`
    );
  };

  // Optimistic lock: only succeeds if status is still bounty_open
  const handleClaimBounty = async (id) => {
    const { data, error } = await supabase
      .from('favors')
      .update({ to_user: myId, status: 'active' })
      .eq('id', id)
      .eq('status', 'bounty_open')
      .select();

    if (error) {
      showBanner(error.message);
      return;
    }
    if (!data || data.length === 0) {
      showBanner('Already claimed by someone else');
      await loadData(myId);
      return;
    }
    await loadData(myId);
    showBanner('Bounty claimed!');
  };

  const handleReleaseBounty = async (id) => {
    const { error } = await supabase
      .from('favors')
      .update({ to_user: null, status: 'bounty_open' })
      .eq('id', id);
    if (error) {
      showBanner(error.message);
      return;
    }
    await loadData(myId);
    showBanner('Bounty released back to group');
  };

  const handleAccept = async (id) => {
    const { error } = await supabase
      .from('favors')
      .update({ status: 'active' })
      .eq('id', id);
    if (error) {
      showBanner(error.message);
      return;
    }
    await loadData(myId);
    showBanner('Quest active');
  };

  const handleCancelOwned = async (id) => {
    const { error } = await supabase.from('favors').delete().eq('id', id);
    if (error) {
      showBanner(error.message);
      return;
    }
    setFavors((prev) => prev.filter((f) => f.id !== id));
    showBanner('Canceled');
  };

  const handleDeclineIncoming = async (id) => {
    const { error } = await supabase
      .from('favors')
      .update({ status: 'declined' })
      .eq('id', id);
    if (error) {
      showBanner(error.message);
      return;
    }
    setFavors((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCounter = async (favor) => {
    const idx = TIME_TIERS.findIndex((t) => t.id === favor.tier_id);
    const nextTier = TIME_TIERS[Math.min(idx + 1, TIME_TIERS.length - 1)];
    const { error } = await supabase
      .from('favors')
      .update({
        tier_id: nextTier.id,
        locked_points: nextTier.points,
        status: 'countered',
      })
      .eq('id', favor.id);
    if (error) {
      showBanner(error.message);
      return;
    }
    await loadData(myId);
    showBanner(`Countered to +${nextTier.points} pts`);
  };

  const handleMarkDone = async (id) => {
    const { error } = await supabase
      .from('favors')
      .update({ status: 'waiting_confirm' })
      .eq('id', id);
    if (error) {
      showBanner(error.message);
      return;
    }
    await loadData(myId);
  };

  const handleConfirmPassed = async (favor) => {
    const { error } = await supabase
      .from('favors')
      .update({ status: 'passed', completed_at: new Date().toISOString() })
      .eq('id', favor.id);
    if (error) {
      showBanner(error.message);
      return;
    }
    triggerNeutralBurst();
    await loadData(myId);
    showBanner(
      favor.locked_points > 0
        ? `Completed • +${favor.locked_points} pts`
        : 'Completed • Vibe up'
    );
  };

  // Auto-filter declined & expired pending/open favors
  const visibleFavors = favors.filter((f) => {
    if (f.status === 'declined') return false;
    if (
      (f.status === 'pending' || f.status === 'bounty_open') &&
      f.expires_at &&
      new Date(f.expires_at).getTime() <= now
    ) {
      return false;
    }
    return true;
  });

  const getGroupNotifCount = (groupId) =>
    visibleFavors.filter((f) => {
      if (f.group_id !== groupId) return false;
      if (f.status === 'bounty_open' && f.from_user !== myId) return true;
      if (f.status === 'waiting_confirm' && f.from_user === myId) return true;
      return false;
    }).length;

  const getFriendNotifCount = (friendId) =>
    visibleFavors.filter((f) => {
      if (f.group_id !== null) return false;
      if (
        f.from_user === friendId &&
        f.to_user === myId &&
        (f.status === 'pending' || f.status === 'surprise_pending')
      ) {
        return true;
      }
      if (
        f.from_user === myId &&
        f.to_user === friendId &&
        (f.status === 'countered' || f.status === 'waiting_confirm')
      ) {
        return true;
      }
      return false;
    }).length;

  const activeQuests = visibleFavors.filter((f) => f.status === 'active');

  const tabQuests = visibleFavors.filter((f) => {
    if (isGroupView && selectedGroup) return f.group_id === selectedGroup.id;
    if (selectedFriend) {
      const direct =
        f.group_id === null &&
        ((f.from_user === myId && f.to_user === selectedFriend.id) ||
          (f.from_user === selectedFriend.id && f.to_user === myId));
      const completedBounty =
        f.type === 'bounty' &&
        f.status === 'passed' &&
        ((f.from_user === myId && f.to_user === selectedFriend.id) ||
          (f.from_user === selectedFriend.id && f.to_user === myId));
      return direct || completedBounty;
    }
    return false;
  });

  const openQuests = tabQuests.filter((f) => f.status !== 'passed');
  const pastQuests = tabQuests.filter((f) => f.status === 'passed');
  const displayedQuests = questTab === 'active' ? openQuests : pastQuests;

  const partnerName = isGroupView
    ? selectedGroup?.name || 'Group'
    : selectedFriend?.name || '';

  const currentPoints =
    !isGroupView && selectedFriend
      ? getDecayedPoints(visibleFavors, myId, selectedFriend.id, now)
      : 0;
  const vibe = getVibeState(currentPoints);

  return (
    <div className="app-shell">
      {banner && <div className="mission-banner">{banner}</div>}

      {/* Neutral Completion Burst Overlay */}
      {burstParticles.length > 0 && (
        <div className="burst-layer" aria-hidden="true">
          {burstParticles.map((p) => (
            <span
              key={p.id}
              className="burst-particle"
              style={{
                color: p.color,
                '--tx': p.tx,
                '--ty': p.ty,
                '--rot': p.rot,
                '--scale': p.scale,
                animationDelay: p.delay,
              }}
            >
              {p.char}
            </span>
          ))}
        </div>
      )}

      {/* Clean Production Header */}
      <header className="top-bar">
        <div className="brand-lockup">
          <NudgeLogo />
          <h1>Nudge</h1>
        </div>
        <div className="header-controls">
          <button type="button" className="profile-pill-btn" onClick={openProfileView}>
            <span>{myProfile?.avatar || '🧑🏽‍💻'}</span>{' '}
            {myProfile?.display_name}{' '}
            <span className="pill-handle">@{myProfile?.username}</span>
          </button>
          <button
            type="button"
            className="refresh-pill-btn"
            onClick={() => loadData(myId)}
            title="Sync latest favors"
            aria-label="Refresh"
          >
            {loadingData ? '…' : '↻'}
          </button>
        </div>
      </header>

      {/* Live Green Active Mission Bar */}
      {activeQuests.length > 0 && (
        <section className="active-hud-bar">
          <div className="ping-wrapper">
            <span className="ping-ring" />
            <span className="ping-dot" />
          </div>
          <div className="active-hud-info">
            <span className="active-hud-label">
              Active • {getName(activeQuests[0].to_user)} is on it for{' '}
              {getName(activeQuests[0].from_user)}
            </span>
            <p className="active-hud-title">
              {activeQuests[0].verb} {activeQuests[0].detail}
            </p>
            {activeQuests[0].location && (
              <a
                className="active-hud-loc"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  activeQuests[0].location
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                📍 {activeQuests[0].location} ↗
              </a>
            )}
          </div>
          <span className="active-hud-pts">
            {activeQuests[0].locked_points > 0
              ? `+${activeQuests[0].locked_points}`
              : '♥'}
          </span>
        </section>
      )}

      {/* Groups, Friends & Friend Requests */}
      <section className="crew-section">
        <div className="crew-bar-header">
          <span className="crew-section-title">GROUPS & FRIENDS</span>
          <div className="crew-add-actions">
            <button type="button" className="mini-add-btn" onClick={() => setView('create_group')}>
              + Group
            </button>
            <button
              type="button"
              className={`mini-add-btn ${incomingRequests.length > 0 ? 'has-requests' : ''}`}
              onClick={() => {
                setFriendError('');
                setView('add_friend');
              }}
            >
              + Friend
              {incomingRequests.length > 0 && (
                <span className="btn-badge">{incomingRequests.length}</span>
              )}
            </button>
          </div>
        </div>

        {/* Incoming & Outgoing Friend Requests Card */}
        {view === 'home' && (incomingRequests.length > 0 || outgoingRequests.length > 0) && (
          <div className="requests-card">
            {incomingRequests.length > 0 && (
              <div>
                <div className="requests-section-label">
                  Incoming Friend Requests ({incomingRequests.length})
                </div>
                {incomingRequests.map((req) => (
                  <div key={req.friendshipId} className="request-row">
                    <div className="request-info">
                      <span className="request-avatar">{req.avatar}</span>
                      <div className="request-identity">
                        <span className="request-name">{req.name}</span>
                        <span className="request-handle">@{req.username}</span>
                      </div>
                    </div>
                    <div className="request-actions">
                      <button
                        type="button"
                        className="btn-req-accept"
                        disabled={busyFriendshipId === req.friendshipId}
                        onClick={() => handleAcceptFriend(req)}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn-req-decline"
                        disabled={busyFriendshipId === req.friendshipId}
                        onClick={() => handleRemoveFriendRequest(req, `Declined @${req.username}`)}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {incomingRequests.length > 0 && outgoingRequests.length > 0 && (
              <div className="request-divider" />
            )}

            {outgoingRequests.length > 0 && (
              <div>
                <div className="requests-section-label muted">
                  Sent Requests ({outgoingRequests.length})
                </div>
                {outgoingRequests.map((req) => (
                  <div key={req.friendshipId} className="request-row">
                    <div className="request-info">
                      <span className="request-avatar">{req.avatar}</span>
                      <div className="request-identity">
                        <span className="request-name">{req.name}</span>
                        <span className="request-handle">@{req.username} • Pending</span>
                      </div>
                    </div>
                    <div className="request-actions">
                      <button
                        type="button"
                        className="btn-req-decline"
                        disabled={busyFriendshipId === req.friendshipId}
                        onClick={() =>
                          handleRemoveFriendRequest(req, `Canceled request to @${req.username}`)
                        }
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {groups.length === 0 &&
        friends.length === 0 &&
        incomingRequests.length === 0 &&
        outgoingRequests.length === 0 ? (
          <div className="profile-card" style={{ textAlign: 'center', marginBottom: 0 }}>
            <p className="profile-subtext">
              Your crew is empty. Tap <strong>+ Friend</strong> to send a request by{' '}
              <code>@username</code>.
            </p>
          </div>
        ) : groups.length > 0 || friends.length > 0 ? (
          <div className="crew-strip">
            {groups.map((grp) => {
              const key = `grp:${grp.id}`;
              const isSelected = key === selectedKey;
              const notifCount = getGroupNotifCount(grp.id);
              return (
                <button
                  key={key}
                  type="button"
                  className={`crew-item group-tile ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedKey(key);
                    setQuestTab('active');
                    setView('home');
                  }}
                >
                  <div className="crew-avatar group-avatar">
                    <span className="crew-face">{grp.icon}</span>
                    {notifCount > 0 && <span className="notif-badge">{notifCount}</span>}
                  </div>
                  <span className="crew-name">{grp.name}</span>
                  <span className="crew-role">{grp.memberIds.length} members</span>
                </button>
              );
            })}

            {friends.map((friend) => {
              const key = `fr:${friend.id}`;
              const fPoints = getDecayedPoints(visibleFavors, myId, friend.id, now);
              const fVibe = getVibeState(fPoints);
              const isSelected = key === selectedKey;
              const notifCount = getFriendNotifCount(friend.id);

              return (
                <button
                  key={key}
                  type="button"
                  className={`crew-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedKey(key);
                    setQuestTab('active');
                    setView('home');
                  }}
                >
                  <div className="crew-avatar">
                    <span className="crew-face">{friend.avatar}</span>
                    <span className="crew-vibe-chip" title={fVibe.label}>
                      {fVibe.emoji}
                    </span>
                    {notifCount > 0 && <span className="notif-badge">{notifCount}</span>}
                  </div>
                  <span className="crew-name">{friend.name}</span>
                  <span className="crew-role">{friend.role}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* PROFILE EDIT VIEW (with Log Out) */}
      {view === 'profile' && (
        <form className="composer-card" onSubmit={handleSaveProfile}>
          <div className="composer-header">
            <span className="composer-title">Your Profile</span>
            <button type="button" className="back-link" onClick={() => setView('home')}>
              Cancel
            </button>
          </div>

          <p className="profile-subtext" style={{ marginBottom: 8 }}>
            Handle: <strong style={{ color: '#00e5ff' }}>@{myProfile?.username}</strong> (unique)
          </p>

          <label className="field-label">Pick your avatar</label>
          <div className="emoji-picker-grid">
            {AVATAR_OPTIONS.map((em) => (
              <button
                key={em}
                type="button"
                className={`emoji-opt ${profFace === em ? 'selected' : ''}`}
                onClick={() => setProfFace(em)}
              >
                {em}
              </button>
            ))}
          </div>

          <label className="field-label">Display Name</label>
          <input
            type="text"
            className="favor-input"
            value={profName}
            onChange={(e) => setProfName(e.target.value)}
            required
          />

          <button type="submit" className="send-btn" style={{ marginTop: 16 }}>
            Save Profile
          </button>

          <button type="button" className="btn-logout" onClick={handleLogout}>
            Log Out
          </button>
        </form>
      )}

      {/* SEND FRIEND REQUEST BY UNIQUE USERNAME */}
      {view === 'add_friend' && (
        <form className="composer-card" onSubmit={handleAddFriend}>
          <div className="composer-header">
            <span className="composer-title">Send Friend Request</span>
            <button type="button" className="back-link" onClick={() => setView('home')}>
              Cancel
            </button>
          </div>

          <label className="field-label" style={{ marginTop: 0 }}>Friend's Username</label>
          <div className="location-input-wrap">
            <span className="loc-icon handle-at">@</span>
            <input
              type="text"
              className="favor-input loc-field"
              value={friendHandle}
              onChange={(e) => {
                setFriendHandle(cleanHandle(e.target.value));
                setFriendError('');
              }}
              placeholder="maya_r"
              autoCapitalize="none"
              autoFocus
              required
            />
          </div>

          <label className="field-label">Label (e.g. Roommate, Family, Friend)</label>
          <input
            type="text"
            className="favor-input"
            value={newFriendRole}
            onChange={(e) => setNewFriendRole(e.target.value)}
            placeholder="Roommate, Family, Partner, Friend..."
          />

          {friendError && <div className="auth-error">{friendError}</div>}

          <button
            type="submit"
            className="send-btn"
            style={{ marginTop: 16 }}
            disabled={submittingFriend}
          >
            {submittingFriend ? 'Sending...' : 'Send Request'}
          </button>
        </form>
      )}

      {/* CREATE GROUP VIEW */}
      {view === 'create_group' && (
        <form className="composer-card" onSubmit={handleCreateGroup}>
          <div className="composer-header">
            <span className="composer-title">Create a Group</span>
            <button type="button" className="back-link" onClick={() => setView('home')}>
              Cancel
            </button>
          </div>

          <label className="field-label" style={{ marginTop: 0 }}>Group Icon</label>
          <div className="emoji-picker-grid">
            {GROUP_ICONS.map((ic) => (
              <button
                key={ic}
                type="button"
                className={`emoji-opt ${newGroupIcon === ic ? 'selected' : ''}`}
                onClick={() => setNewGroupIcon(ic)}
              >
                {ic}
              </button>
            ))}
          </div>

          <label className="field-label">Group Name</label>
          <input
            type="text"
            className="favor-input"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="e.g. Roommates, Family, Golf Crew..."
            autoFocus
            required
          />

          <label className="field-label">Select Members</label>
          {friends.length === 0 ? (
            <p className="profile-subtext">Add friends first to invite them into a group.</p>
          ) : (
            <div className="member-checklist">
              {friends.map((fr) => {
                const checked = newGroupMembers.includes(fr.id);
                return (
                  <button
                    key={fr.id}
                    type="button"
                    className={`member-chip ${checked ? 'selected' : ''}`}
                    onClick={() => toggleGroupMember(fr.id)}
                  >
                    <span>{fr.avatar}</span> {fr.name} {checked ? '✓' : '+'}
                  </button>
                );
              })}
            </div>
          )}

          <button type="submit" className="send-btn" style={{ marginTop: 16 }}>
            Create Group
          </button>
        </form>
      )}

      {/* HOME VIEW */}
      {view === 'home' && (selectedGroup || selectedFriend) && (
        <>
          {isGroupView && selectedGroup ? (
            <section className="profile-card">
              <div className="profile-left" style={{ marginBottom: 8 }}>
                <div className="vibe-avatar bounty-avatar">
                  <span className="vibe-emoji">{selectedGroup.icon}</span>
                </div>
                <div>
                  <h2 className="partner-name">{selectedGroup.name}</h2>
                  <span className="vibe-badge" style={{ color: '#00e5ff' }}>
                    Group Bounties • First to claim locks it
                  </span>
                </div>
              </div>
              <div className="member-pill-row">
                {selectedGroup.memberIds.map((mId) => {
                  const p = profilesById[mId];
                  return p ? (
                    <span key={mId} className="member-mini-pill">
                      {p.avatar || '🧑🏽'} {p.display_name}
                    </span>
                  ) : null;
                })}
              </div>
            </section>
          ) : (
            selectedFriend && (
              <section className="profile-card">
                <div className="profile-left">
                  <div className={`vibe-avatar ${vibe.anim}`}>
                    <span className="vibe-emoji" role="img" aria-label={vibe.label}>
                      {vibe.emoji}
                    </span>
                  </div>
                  <div>
                    <h2 className="partner-name">
                      {selectedFriend.name}{' '}
                      <span className="friend-handle">@{selectedFriend.username}</span>
                    </h2>
                    <span className="vibe-badge" style={{ color: vibe.color }}>
                      {vibe.label} • {currentPoints} recent pts
                    </span>
                  </div>
                </div>

                <div className="vibe-bar-track">
                  <div
                    className="vibe-bar-fill"
                    style={{ width: `${vibe.percent}%`, background: vibe.color }}
                  />
                </div>
                <p className="profile-subtext">
                  {vibe.desc} <span className="decay-note">(14-day rolling vibe)</span>
                </p>
              </section>
            )
          )}

          {/* Launcher Buttons */}
          <section className="launcher-grid">
            <button className="launcher-card launcher-primary" onClick={() => openQuestMode('request')}>
              <span className="launcher-title">
                {isGroupView ? 'Post Bounty' : 'Nudge'}
              </span>
              <span className="launcher-sub">
                {isGroupView ? `Open to ${selectedGroup.name}` : 'Request a favor'}
              </span>
            </button>

            <button
              className="launcher-card launcher-mark"
              onClick={() => openQuestMode('mark')}
              disabled={friends.length === 0}
            >
              <span className="launcher-title">Mark a Quest</span>
              <span className="launcher-sub">Log a surprise favor</span>
            </button>
          </section>

          {/* Active vs Past Favors Tabs */}
          <section className="feed">
            <div className="quest-tabs">
              <button
                type="button"
                className={`quest-tab-btn ${questTab === 'active' ? 'active' : ''}`}
                onClick={() => setQuestTab('active')}
              >
                {isGroupView
                  ? `Open & Active (${openQuests.length})`
                  : `Active (${openQuests.length})`}
              </button>
              <button
                type="button"
                className={`quest-tab-btn ${questTab === 'past' ? 'active' : ''}`}
                onClick={() => setQuestTab('past')}
              >
                Past Favors ({pastQuests.length})
              </button>
            </div>

            {displayedQuests.length === 0 && (
              <p className="empty-state">
                {questTab === 'active'
                  ? `No active favors for ${partnerName}.`
                  : `No completed favors for ${partnerName} yet.`}
              </p>
            )}

            {displayedQuests.map((favor) => {
              const tier = TIME_TIERS.find((t) => t.id === favor.tier_id) || TIME_TIERS[0];
              const isRecipient = favor.to_user === myId;
              const isRequester = favor.from_user === myId;
              const canCounter = favor.tier_id !== 'mission';
              const timeLeft = formatTimeLeft(favor.expires_at, now);
              const grp = groups.find((g) => g.id === favor.group_id);

              return (
                <div key={favor.id} className={`quest-card status-${favor.status}`}>
                  <div className="quest-top">
                    <span className="quest-ping">
                      {favor.type === 'bounty'
                        ? favor.status === 'bounty_open'
                          ? `${grp?.icon || '🎯'} ${getName(favor.from_user)} posted to ${grp?.name || 'Group'}`
                          : `${grp?.icon || '🎯'} ${getName(favor.from_user)}’s Bounty • Claimed by ${getName(favor.to_user)}`
                        : favor.type === 'surprise'
                        ? `${getName(favor.from_user)} logged a surprise`
                        : `${getName(favor.from_user)} would appreciate this`}
                    </span>
                    <span className="quest-pts">
                      {favor.locked_points > 0 ? `+${favor.locked_points} pts` : '♥ Free'}
                    </span>
                  </div>

                  <h3 className="quest-title">
                    <span className="verb-pill">{favor.verb}</span> {favor.detail}
                  </h3>

                  <div className="pill-row">
                    {favor.location && (
                      <a
                        className="waypoint-pill"
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          favor.location
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        📍 {favor.location} ↗
                      </a>
                    )}
                    {timeLeft && favor.status !== 'passed' && (
                      <span className="expiry-pill">⏱ {timeLeft}</span>
                    )}
                  </div>

                  {favor.photo_url && (
                    <div className="receipt-preview">
                      <img src={favor.photo_url} alt="Favor receipt" />
                    </div>
                  )}

                  <div className="quest-meta">
                    <span>
                      {tier.label} · {tier.time}
                    </span>
                    <span className="status-tag">
                      {favor.status === 'bounty_open'
                        ? 'Open to group'
                        : favor.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="quest-actions">
                    {favor.status === 'bounty_open' && !isRequester && (
                      <button className="btn-primary" onClick={() => handleClaimBounty(favor.id)}>
                        Claim Bounty
                      </button>
                    )}

                    {favor.status === 'bounty_open' && isRequester && (
                      <>
                        <span className="waiting-note" style={{ flex: 1, alignSelf: 'center' }}>
                          Open to {grp?.name || 'group'} — waiting for a claim...
                        </span>
                        <button
                          className="btn-ghost"
                          style={{ flex: '0 0 auto', padding: '7px 12px' }}
                          onClick={() => handleCancelOwned(favor.id)}
                        >
                          Cancel
                        </button>
                      </>
                    )}

                    {favor.status === 'pending' && isRecipient && (
                      <>
                        <button className="btn-primary" onClick={() => handleAccept(favor.id)}>
                          Accept
                        </button>
                        {canCounter && (
                          <button className="btn-secondary" onClick={() => handleCounter(favor)}>
                            Counter ↑
                          </button>
                        )}
                        <button className="btn-ghost" onClick={() => handleDeclineIncoming(favor.id)}>
                          Pass
                        </button>
                      </>
                    )}

                    {favor.status === 'pending' && isRequester && (
                      <>
                        <span className="waiting-note" style={{ flex: 1, alignSelf: 'center' }}>
                          Waiting on {getName(favor.to_user)}...
                        </span>
                        <button
                          className="btn-ghost"
                          style={{ flex: '0 0 auto', padding: '7px 12px' }}
                          onClick={() => handleCancelOwned(favor.id)}
                        >
                          Cancel
                        </button>
                      </>
                    )}

                    {favor.status === 'countered' && isRequester && (
                      <>
                        <button className="btn-primary" onClick={() => handleAccept(favor.id)}>
                          Approve (+{favor.locked_points} pts)
                        </button>
                        <button className="btn-ghost" onClick={() => handleCancelOwned(favor.id)}>
                          Cancel
                        </button>
                      </>
                    )}

                    {favor.status === 'countered' && isRecipient && (
                      <span className="waiting-note">
                        Counter sent — waiting on {getName(favor.from_user)}...
                      </span>
                    )}

                    {favor.status === 'active' && isRecipient && (
                      <>
                        <label className="btn-secondary photo-upload-btn">
                          📷 {favor.photo_url ? 'Photo ✓' : 'Receipt'}
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => handlePhotoSelect(e, favor.id)}
                          />
                        </label>
                        <button className="btn-mint" onClick={() => handleMarkDone(favor.id)}>
                          Mark Done ✓
                        </button>
                        {favor.type === 'bounty' && (
                          <button className="btn-ghost" onClick={() => handleReleaseBounty(favor.id)}>
                            Release
                          </button>
                        )}
                      </>
                    )}

                    {favor.status === 'active' && !isRecipient && (
                      <span className="waiting-note">{getName(favor.to_user)} is on it.</span>
                    )}

                    {favor.status === 'waiting_confirm' && isRequester && (
                      <button className="btn-mint" onClick={() => handleConfirmPassed(favor)}>
                        {favor.locked_points > 0
                          ? `Confirm & Award +${favor.locked_points} pts`
                          : 'Confirm Completed'}
                      </button>
                    )}

                    {favor.status === 'waiting_confirm' && !isRequester && (
                      <span className="waiting-note">
                        Waiting for {getName(favor.from_user)} to confirm...
                      </span>
                    )}

                    {favor.status === 'surprise_pending' && isRecipient && (
                      <>
                        <button className="btn-mint" onClick={() => handleConfirmPassed(favor)}>
                          {favor.locked_points > 0
                            ? `Appreciated! +${favor.locked_points} pts`
                            : 'Appreciated!'}
                        </button>
                        <button className="btn-ghost" onClick={() => handleDeclineIncoming(favor.id)}>
                          Dismiss
                        </button>
                      </>
                    )}

                    {favor.status === 'surprise_pending' && !isRecipient && (
                      <span className="waiting-note">
                        Sent — waiting on {getName(favor.to_user)} to confirm.
                      </span>
                    )}

                    {favor.status === 'passed' && (
                      <span className="passed-note">
                        ✓ Completed by{' '}
                        {favor.type === 'surprise'
                          ? getName(favor.from_user)
                          : getName(favor.to_user)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        </>
      )}

      {/* QUEST COMPOSER FORM */}
      {(view === 'request' || view === 'mark') && (
        <form className="composer-card" onSubmit={handleSubmitQuest}>
          <div className="composer-header">
            <span className="composer-title">
              {view === 'request'
                ? isGroupView
                  ? `Post Bounty to ${groups.find((g) => g.id === Number(bountyGroupId))?.name || partnerName}`
                  : `Nudge ${partnerName}`
                : `Mark a Quest for ${getName(surpriseTargetId)}`}
            </span>
            <button type="button" className="back-link" onClick={() => setView('home')}>
              Cancel
            </button>
          </div>

          <div className="preset-row">
            {QUICK_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="preset-chip"
                onClick={() => applyPreset(p)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="builder-row">
            <select className="verb-select" value={verb} onChange={(e) => setVerb(e.target.value)}>
              {(view === 'request' ? REQUEST_VERBS : SURPRISE_VERBS).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="favor-input"
              placeholder={view === 'request' ? 'an iced coffee, a ride...' : 'a coffee, gas, lunch...'}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              autoFocus
            />
          </div>

          {/* Collapsible Location Field */}
          {!showLocationInput ? (
            <button
              type="button"
              className="collapse-toggle-btn"
              onClick={() => setShowLocationInput(true)}
            >
              📍 + Add location (optional)
            </button>
          ) : (
            <div className="collapsible-loc-box">
              <div className="field-label-row">
                <label className="field-label" style={{ margin: 0 }}>Location</label>
                <button
                  type="button"
                  className="collapse-hide-btn"
                  onClick={() => {
                    setShowLocationInput(false);
                    setLocation('');
                  }}
                >
                  Hide ✕
                </button>
              </div>
              <div className="location-input-wrap">
                <span className="loc-icon">📍</span>
                <input
                  type="text"
                  className="favor-input loc-field"
                  placeholder="Starbucks, Target, apartment..."
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
          )}

          {/* Group dropdown ONLY shown when on a Group view */}
          {view === 'request' && isGroupView && (
            <>
              <label className="field-label">Post to group</label>
              <select
                className="favor-input"
                value={bountyGroupId}
                onChange={(e) => setBountyGroupId(e.target.value)}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.icon} {g.name}
                  </option>
                ))}
              </select>
            </>
          )}

          {/* Friend picker if logging a surprise while viewing a Group */}
          {view === 'mark' && isGroupView && friends.length > 0 && (
            <>
              <label className="field-label">Surprise for</label>
              <select
                className="favor-input"
                value={surpriseTargetId}
                onChange={(e) => setSurpriseTargetId(e.target.value)}
              >
                {friends.map((fr) => (
                  <option key={fr.id} value={fr.id}>
                    {fr.avatar} {fr.name} (@{fr.username})
                  </option>
                ))}
              </select>
            </>
          )}

          {view === 'request' && (
            <>
              <label className="field-label">Needed by</label>
              <div className="expiry-grid">
                {EXPIRATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`expiry-btn ${expirationId === opt.id ? 'selected' : ''}`}
                    onClick={() => setExpirationId(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {view === 'mark' && (
            <>
              <label className="field-label">Photo Receipt (optional)</label>
              <label className="form-photo-picker">
                📷 {formPhotoPreview ? 'Photo attached (tap to change)' : 'Attach a photo'}
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handlePhotoSelect(e)}
                />
              </label>
              {formPhotoPreview && (
                <div className="receipt-preview" style={{ marginTop: 8 }}>
                  <img src={formPhotoPreview} alt="Preview" />
                </div>
              )}

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={requestPointsOnSurprise}
                  onChange={(e) => setRequestPointsOnSurprise(e.target.checked)}
                />
                <span>Request points for this favor</span>
              </label>
            </>
          )}

          {(view === 'request' || requestPointsOnSurprise) && (
            <>
              <label className="field-label">Effort & Points</label>
              <div className="tier-grid">
                {TIME_TIERS.map((tier) => (
                  <button
                    type="button"
                    key={tier.id}
                    className={`tier-btn ${selectedTier === tier.id ? 'selected' : ''}`}
                    onClick={() => setSelectedTier(tier.id)}
                  >
                    <span className="tier-name">{tier.label}</span>
                    <span className="tier-meta">
                      {tier.time} · +{tier.points}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          <button type="submit" className="send-btn" disabled={submitting}>
            {submitting
              ? 'Sending...'
              : view === 'request'
              ? isGroupView
                ? 'Post Group Bounty'
                : `Nudge ${partnerName}`
              : 'Send Surprise'}
          </button>
        </form>
      )}
    </div>
  );
}