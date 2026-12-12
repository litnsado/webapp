/* ================================================================
   ROOTS — data layer
   Supabase client, anonymous auth, typed accessors.
   Exposes window.ROOTS. Pages must not touch the client directly.
   ================================================================ */

(function () {
  'use strict';

  const SUPABASE_URL      = 'https://djlfercvxngnspybbjzv.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRqbGZlcmN2eG5nbnNweWJianp2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4NzE1NDksImV4cCI6MjEwNTQ0NzU0OX0.oG6Uvjuq8NNoqKLK_XTdwg-1abuak_us-Jf_bkqAdIA';

  const BUCKET = 'alumni-photos';
  const APP_BASE_URL = new URL('../', document.currentScript.src);
  const GOOGLE_REDIRECT_URL = new URL('account.html?google=1', APP_BASE_URL).href;

  if (!window.supabase || !window.supabase.createClient) {
    console.error('[ROOTS] Supabase SDK failed to load. Check the CDN script tag.');
    window.ROOTS = { ready: Promise.resolve(null), error: 'sdk-missing' };
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'roots.auth'
    }
  });

  // Treasure-hunt participants use a dedicated SMS-verified session.
  // It never replaces ROOTS' legacy anonymous/member session.
  let gameParticipantClient = null;
  function createGameParticipantClient() {
    if (gameParticipantClient) return gameParticipantClient;
    gameParticipantClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'roots.game.event-access.auth'
      }
    });
    return gameParticipantClient;
  }

  // Keep game-admin sign-in separate so it cannot replace the team's anonymous session.
  function createGameAdminClient() {
    return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'roots.game.admin.auth'
      }
    });
  }

  let authPromise = null;

  function ensureAuth() {
    if (authPromise) return authPromise;

    authPromise = (async () => {
      // Supabase-js handles the OAuth PKCE callback during client initialization.
      // getSession waits for that initialization and returns the persisted member session.
      const url = new URL(location.href);
      const isOAuthReturn = url.searchParams.has('code')
        || url.searchParams.has('google')
        || url.searchParams.has('error')
        || url.searchParams.has('error_description');

      // Exchange the OAuth PKCE code explicitly before reading any existing
      // (possibly anonymous) session. This is essential because detectSessionInUrl
      // is disabled on this shared client.
      const oauthCode = url.searchParams.get('code');
      if (oauthCode) {
        const { data, error } = await client.auth.exchangeCodeForSession(oauthCode);
        if (error) throw error;
        url.searchParams.delete('code');
        history.replaceState(history.state, '', url);
        return data.session;
      }

      const tokenHash = url.searchParams.get('token_hash');
      const tokenType = url.searchParams.get('type');
      const allowedTypes = ['email', 'signup', 'invite', 'magiclink', 'recovery', 'email_change'];
      if (tokenHash && allowedTypes.includes(tokenType)) {
        const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: tokenType });
        if (error) throw error;
        url.searchParams.delete('token_hash');
        url.searchParams.delete('type');
        history.replaceState(history.state, '', url);
        return data.session;
      }

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      const session = sessionData?.session || null;
      if (session) {
        if (url.searchParams.has('code')) {
          url.searchParams.delete('code');
          history.replaceState(history.state, '', url);
        }
        return session;
      }

      // Do not mask a failed OAuth callback by creating a fresh guest session.
      if (isOAuthReturn) {
        throw new Error('Google sign-in returned to ROOTS, but the member session could not be restored. Please retry Google sign-in.');
      }

      const { data: guestData, error: guestError } = await client.auth.signInAnonymously();
      if (guestError) throw guestError;
      return guestData.session;
    })();

    // Cache only concurrent requests. Keeping a completed session promise
    // caused callers to see a stale guest after sign-in or sign-out.
    const pending = authPromise;
    return pending.finally(() => {
      if (authPromise === pending) authPromise = null;
    });
  }

  async function getAuthState() {
    const session = await ensureAuth();
    const user = session?.user ?? null;
    return { session, user, isAnonymous: user?.is_anonymous === true };
  }

  async function getIdentityProviders() {
    const { user } = await getAuthState();
    const providers = new Set([...(user?.app_metadata?.providers || []), ...(user?.identities || []).map((identity) => identity.provider)]);
    const { data, error } = await client.auth.getUserIdentities();
    if (!error) for (const identity of data?.identities || []) providers.add(identity.provider);
    return [...providers];
  }

  async function linkEmailToCurrentAccount(email) {
    const { user } = await getAuthState();
    if (!user?.is_anonymous) throw new Error('Sign out and return as a guest before linking a new email.');
    const redirectTo = new URL('account.html?email-confirmed=1', APP_BASE_URL).href;
    const { data, error } = await client.auth.updateUser(
      { email: String(email || '').trim() },
      { emailRedirectTo: redirectTo }
    );
    if (error) throw error;
    return data;
  }

  async function signInWithEmail(email, password) {
    const { data, error } = await client.auth.signInWithPassword({
      email: String(email || '').trim(), password
    });
    if (error) throw error;
    authPromise = null;
    return data;
  }

  async function linkGoogleIdentity() {
    const { user } = await getAuthState();
    if (!user) throw new Error('Open a ROOTS guest or member account first.');
    const { data, error } = await client.auth.linkIdentity({
      provider: 'google',
      options: { redirectTo: GOOGLE_REDIRECT_URL }
    });
    if (error) throw error;
    return data;
  }

  async function signInWithGoogle(returnTo = '') {
    // Preserve the initiating game route in this tab during Google OAuth.
    if (returnTo) {
      try {
        const target = new URL(returnTo, location.href);
        const base = new URL(APP_BASE_URL.href);
        if (target.origin === base.origin && target.pathname.startsWith(base.pathname)) {
          sessionStorage.setItem('roots.auth.returnTo', target.href);
        }
      } catch (_) {}
    }
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: GOOGLE_REDIRECT_URL }
    });
    if (error) throw error;
    authPromise = null;
    return data;
  }

  async function setAccountPassword(password) {
    const { data, error } = await client.auth.updateUser({ password });
    if (error) throw error;
    authPromise = null;
    return data;
  }

  async function sendPasswordReset(email) {
    const redirectTo = new URL('account.html?password-reset=1', APP_BASE_URL).href;
    const { error } = await client.auth.resetPasswordForEmail(String(email || '').trim(), { redirectTo });
    if (error) throw error;
  }

  async function signOutMember() {
    const { user } = await getAuthState();
    if (!user || user.is_anonymous) return getAuthState();
    const { error } = await client.auth.signOut();
    if (error) throw error;
    authPromise = null;
    return getAuthState();
  }

  async function currentUserId() {
    const session = await ensureAuth();
    return session?.user?.id ?? null;
  }

  async function verifyInvite(code) {
    if (!code) return false;
    await ensureAuth();
    const { data, error } = await client.rpc('verify_invite', {
      p_code: String(code).trim().toUpperCase()
    });
    if (error) throw error;
    return data === true;
  }

  async function getConfig() {
    return {
      schoolName: 'Government Higher Secondary School, Dhalavaipettai',
      batchLabel: 'SSLC Batch 2006-07'
    };
  }

  const PROFILE_CARD_FIELDS = `
    id, first_name, second_name, nickname, gender, profession, company,
    location, whatsapp, phone_visible, school_photo, current_photo,
    birth_day, birth_month, status, created_at,
    class_history ( class_no, section, group_name )
  `;

  async function getDirectory() {
    await ensureAuth();
    const { data, error } = await client
      .from('profiles')
      .select(PROFILE_CARD_FIELDS)
      .eq('status', 'Approved')
      .order('first_name', { ascending: true });

    if (error) throw error;
    return data ?? [];
  }

  async function getProfile(id) {
    if (!id) throw new Error('Missing profile id');
    await ensureAuth();
    const { data, error } = await client
      .from('profiles')
      .select(PROFILE_CARD_FIELDS)
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    return data;
  }

  let ownProfilePromise = null;

  function getMyProfile(force = false) {
    if (force) ownProfilePromise = null;
    if (ownProfilePromise) return ownProfilePromise;

    ownProfilePromise = (async () => {
      const uid = await currentUserId();
      if (!uid) return null;

      const { data, error } = await client
        .from('profiles')
        .select(PROFILE_CARD_FIELDS)
        .eq('owner_id', uid)
        .maybeSingle();

      if (error) throw error;
      return data;
    })();

    return ownProfilePromise;
  }

  const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
  const TARGET_SIZE      = 1200;
  const JPEG_QUALITY     = 0.82;

  function loadImageFallback(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  }

  async function compressToSquare(file) {
    let src;
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      src = await loadImageFallback(file);
    }

    const w = src.width  || src.naturalWidth;
    const h = src.height || src.naturalHeight;
    const side = Math.min(w, h);
    const sx = (w - side) / 2;
    const sy = (h - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TARGET_SIZE;

    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    if (typeof src.close === 'function') src.close();

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed'))),
        'image/jpeg',
        JPEG_QUALITY
      );
    });
  }

  async function uploadPhoto(file, kind) {
    if (!file) throw new Error('No file selected');
    if (!file.type.startsWith('image/')) throw new Error('Please choose an image');
    if (file.size > MAX_SOURCE_BYTES) throw new Error('Image is too large (max 12 MB)');
    if (kind !== 'school' && kind !== 'current') throw new Error('Invalid photo kind');

    const uid = await currentUserId();
    if (!uid) throw new Error('Not signed in');

    const blob = await compressToSquare(file);
    const path = `${uid}/${kind}.jpg`;

    const { error: upErr } = await client
      .storage
      .from(BUCKET)
      .upload(path, blob, {
        contentType: 'image/jpeg',
        upsert: true,
        cacheControl: '31536000'
      });

    if (upErr) throw upErr;

    const { data } = client.storage.from(BUCKET).getPublicUrl(path);
    return `${data.publicUrl}?v=${Date.now()}`;
  }

  async function joinRoots({ invite, personal, schoolPhoto, currentPhoto, history }) {
    await ensureAuth();

    const { data, error } = await client.rpc('join_roots', {
      p_invite_code:   String(invite || '').toUpperCase(),
      p_first_name:    personal.first_name,
      p_second_name:   personal.second_name   ?? '',
      p_nickname:      personal.nickname      ?? '',
      p_gender:        personal.gender        ?? null,
      p_birth_day:     personal.birth_day     ?? null,
      p_birth_month:   personal.birth_month   ?? null,
      p_profession:    personal.profession    ?? '',
      p_company:       personal.company       ?? '',
      p_location:      personal.location      ?? '',
      p_whatsapp:      personal.whatsapp      ?? '',
      p_phone_visible: personal.phone_visible ?? false,
      p_school_photo:  schoolPhoto  ?? null,
      p_current_photo: currentPhoto ?? null,
      p_history:       history ?? []
    });

    if (error) throw error;
    return data;
  }

  window.ROOTS = Object.assign(window.ROOTS || {}, {
    client,
    createGameAdminClient,
    createGameParticipantClient,
    ready: ensureAuth().catch((e) => { console.error('[ROOTS] auth failed', e); return null; }),

    ensureAuth,
    currentUserId,
    getAuthState,
    getIdentityProviders,
    linkEmailToCurrentAccount,
    signInWithEmail,
    linkGoogleIdentity,
    signInWithGoogle,
    setAccountPassword,
    sendPasswordReset,
    signOutMember,

    getConfig,
    verifyInvite,
    getDirectory,
    getProfile,
    getMyProfile,

    uploadPhoto,
    joinRoots
  });
})();
