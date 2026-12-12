(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const notice = $('#account-notice');
  const params = new URLSearchParams(location.search);

  $('#account-guest').hidden = false;
  $('#guest-title').textContent = 'Checking your account…';
  $('#guest-description').textContent = 'Connecting to ROOTS account access.';
  $('#link-email-form').hidden = true;

  function message(text, kind = 'success') {
    notice.textContent = text;
    notice.dataset.kind = kind;
    notice.hidden = false;
  }

  function clearMessage() { notice.hidden = true; }

  function consumeOAuthCallbackError() {
    const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
    const callbackParams = new URLSearchParams(location.search);
    const description = hashParams.get('error_description')
      || callbackParams.get('error_description')
      || hashParams.get('error')
      || callbackParams.get('error');
    if (!description) return '';

    const cleanUrl = new URL(location.href);
    cleanUrl.hash = '';
    ['error', 'error_code', 'error_description', 'error_uri', 'google'].forEach((key) => cleanUrl.searchParams.delete(key));
    history.replaceState(history.state, '', cleanUrl);
    return description.slice(0, 500);
  }

  function emailLink(profile, anchor) {
    if (!profile?.id) return;
    anchor.href = `./profile.html?id=${encodeURIComponent(profile.id)}`;
    anchor.hidden = false;
  }

  async function render() {
    const state = await ROOTS.getAuthState();
    const user = state.user;
    const guest = state.isAnonymous;
    $('#account-guest').hidden = !guest;
    $('#account-member').hidden = guest;
    $('#account-signin').hidden = true;

    const profile = await ROOTS.getMyProfile(true).catch(() => null);
    if (guest) {
      if (profile) {
        $('#guest-title').textContent = `Welcome, ${ROOTS.displayName(profile)}.`;
        $('#guest-description').textContent = 'Your ROOT Card is connected to this browser’s guest account. Add an email and password to keep access if you change devices.';
        emailLink(profile, $('#my-card-guest'));
      } else {
        $('#guest-title').textContent = 'You’re browsing ROOTS as a guest.';
        $('#guest-description').textContent = 'You can explore the directory and Games Arena. Join ROOTS to create a card, or secure this guest account for next time.';
      }
    } else {
      const email = user?.email || 'Email address not available';
      $('#member-title').textContent = profile ? `Welcome back, ${ROOTS.displayName(profile)}.` : 'Your ROOTS account is ready.';
      $('#member-email').textContent = email;
      if (profile) emailLink(profile, $('#my-card-member'));
      const providers = new Set([...(user?.app_metadata?.providers || []), ...(user?.identities || []).map((identity) => identity.provider)]);
      $('#link-google-member').hidden = providers.has('google');
    }
  }

  async function runGoogle(action, button) {
    clearMessage();
    button.disabled = true;
    try {
      if (action === 'signin') {
        const current = await ROOTS.getAuthState();
        if (current.isAnonymous) {
          const profile = await ROOTS.getMyProfile(true).catch(() => null);
          const guestData = profile ? 'your ROOTS card and game activity' : 'any game activity';
          if (!window.confirm(`This browser has guest access. Signing in with your existing Google account will switch to that ROOTS account. ${guestData} will remain attached to this guest account and will not be merged. Continue?`)) return;
        }
        await ROOTS.signInWithGoogle();
      } else {
        await ROOTS.linkGoogleIdentity();
      }
      message('Opening Google sign-in…');
    } catch (error) {
      const detail = String(error?.message || 'Could not start Google sign-in.');
      const identityAlreadyUsed = /identity.*already.*(linked|exists)|already.*linked.*identity/i.test(detail)
        || error?.code === 'identity_already_exists';
      if (action === 'link' && identityAlreadyUsed) {
        message('This Google account is already connected to another ROOTS account. It cannot be attached to this guest account. Use “Sign in with my existing Google account” instead. Your guest card and activity remain separate.', 'error');
        return;
      }
      const setupHint = /provider|unsupported|not enabled/i.test(detail)
        ? ' Google sign-in needs to be enabled in the Supabase Auth settings first.'
        : /identity|linking/i.test(detail)
          ? ' Supabase Manual Identity Linking must be enabled to connect Google to this account.'
          : '';
      message(detail + setupHint, 'error');
    } finally { button.disabled = false; }
  }

  $('#signin-google-guest').addEventListener('click', (event) => runGoogle('signin', event.currentTarget));
  $('#connect-google').addEventListener('click', (event) => runGoogle('link', event.currentTarget));
  $('#link-google-member').addEventListener('click', (event) => runGoogle('link', event.currentTarget));
  $('#signin-google').addEventListener('click', (event) => runGoogle('signin', event.currentTarget));

  $('#link-email-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const email = new FormData(event.currentTarget).get('email');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await ROOTS.linkEmailToCurrentAccount(email);
      event.currentTarget.reset();
      message('Check your inbox and confirm the email address. Then return here to set your password. Your current ROOT Card stays attached to this account.');
    } catch (error) {
      const detail = String(error?.message || 'Could not connect this email.');
      const setupHint = /identity|linking|anonymous/i.test(detail)
        ? ' Email account linking may need to be enabled in the Supabase Auth settings.'
        : '';
      message(detail + setupHint, 'error');
    } finally { button.disabled = false; }
  });

  $('#show-signin').addEventListener('click', () => {
    $('#account-guest').hidden = true;
    $('#account-member').hidden = true;
    $('#account-signin').hidden = false;
    $('#account-signin').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  $('#back-to-account').addEventListener('click', () => { clearMessage(); render().catch((error) => message(error.message, 'error')); });

  $('#signin-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const form = event.currentTarget;
    const values = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const current = await ROOTS.getAuthState();
      if (current.isAnonymous) {
        const profile = await ROOTS.getMyProfile(true).catch(() => null);
        const guestData = profile ? 'your ROOTS card and game activity' : 'any game activity';
        if (!window.confirm(`This browser has guest access. Signing in will switch away from this guest account, and ${guestData} will stay with it. To keep that data, secure the guest account first. Continue?`)) return;
      }
      await ROOTS.signInWithEmail(values.get('email'), values.get('password'));
      await render();
      message('You’re signed in. Your ROOTS account is available on this device.');
    } catch (error) { message(error?.message || 'Could not sign in. Check your email and password.', 'error'); }
    finally { button.disabled = false; }
  });

  $('#forgot-password').addEventListener('click', async () => {
    clearMessage();
    const email = $('#signin-form [name="email"]').value.trim();
    if (!email) { message('Enter your email address first, then choose Forgot password.', 'error'); return; }
    try { await ROOTS.sendPasswordReset(email); message('If an account matches that email, Supabase will send a password reset link.'); }
    catch (error) { message(error?.message || 'Could not send a reset email.', 'error'); }
  });

  $('#password-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = String(values.get('password') || '');
    if (password.length < 8) { message('Use a password with at least 8 characters.', 'error'); return; }
    if (password !== values.get('confirm')) { message('The two passwords don’t match.', 'error'); return; }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try { await ROOTS.setAccountPassword(password); form.reset(); message('Your password has been saved. You can now sign in on another device.'); }
    catch (error) { message(error?.message || 'Could not save the password.', 'error'); }
    finally { button.disabled = false; }
  });

  $('#signout-button').addEventListener('click', async () => {
    clearMessage();
    const button = $('#signout-button'); button.disabled = true;
    try {
      await ROOTS.signOutMember();
      await render();
      message('You’ve signed out. ROOTS is now open in guest mode on this device.');
    } catch (error) { message(error?.message || 'Could not sign out.', 'error'); }
    finally { button.disabled = false; }
  });

  ROOTS.ready.then(async (session) => {
    if (!session) {
      message('The email link could not be verified. Request a fresh link and try again.', 'error');
      return;
    }
    if (typeof ROOTS.getAuthState !== 'function') {
      message('Account access could not load. Check your connection and reload this page.', 'error');
      $('#guest-title').textContent = 'ROOTS account access is unavailable.';
      $('#guest-description').textContent = 'The account service did not load. You can still use the other ROOTS sections, then return here when connected.';
      return;
    }
    const state = await ROOTS.getAuthState().catch(() => null);
    if (!state?.session) { message('Could not restore account access. Reload the page or request a fresh email link.', 'error'); return; }
    try {
      await render();
      const callbackError = consumeOAuthCallbackError();
      if (callbackError) {
        message(`Google sign-in failed: ${callbackError}`, 'error');
        return;
      }
      if (params.has('google')) {
        const state = await ROOTS.getAuthState();
        const providers = new Set(await ROOTS.getIdentityProviders().catch(() => [
          ...(state.user?.app_metadata?.providers || []),
          ...(state.user?.identities || []).map((identity) => identity.provider)
        ]));
        if (providers.has('google')) message(state.isAnonymous ? 'Google is connected. Your guest ROOTS account and card are preserved.' : 'You’re signed in with Google. Your ROOTS account is ready.');
        else message('Google returned to ROOTS, but no Google identity is linked to this account. If Supabase showed an error, use that message to fix the provider setup; otherwise try again from this same guest/member account.', 'error');
        const clean = new URL(location.href); clean.searchParams.delete('google'); history.replaceState(history.state, '', clean);
        const returnTo = sessionStorage.getItem('roots.auth.returnTo');
        if (!state.isAnonymous && returnTo) {
          sessionStorage.removeItem('roots.auth.returnTo');
          try {
            const target = new URL(returnTo, location.href);
            const base = new URL('./', location.href);
            if (target.origin === base.origin && target.pathname.startsWith(base.pathname)) {
              location.replace(target.href);
              return;
            }
          } catch (_) {}
        }
      }
      if (params.has('email-confirmed')) {
        message('Email confirmed. Set a password below so you can sign in on another device.');
        $('#password-form').closest('details').open = true;
      }
      if (params.has('password-reset')) {
        message('Choose a new password below.');
        $('#password-form').closest('details').open = true;
      }
    } catch (error) { message(error?.message || 'Could not load account details.', 'error'); }
  });
})();
