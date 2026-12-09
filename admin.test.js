'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { Game } = require('./game');
const { isAdminGoogleIdentity, verifiedGoogleIdentity } = require('./google-auth');

const CLIENT_ID = 'barrios-test-client.apps.googleusercontent.com';
const ADMIN_EMAIL = 'admin@example.test';
const validClaims = overrides => ({
  aud: CLIENT_ID,
  iss: 'https://accounts.google.com',
  exp: String(Math.floor(Date.now() / 1000) + 60),
  email_verified: 'true',
  sub: 'google-admin-sub',
  email: ADMIN_EMAIL,
  given_name: 'Admin',
  ...overrides,
});

test('only a verified Google identity matching ADMIN_EMAIL receives administrator status', () => {
  const identity = verifiedGoogleIdentity(validClaims({ email: ' Admin@Example.Test ' }), CLIENT_ID);
  assert.equal(isAdminGoogleIdentity(identity, ADMIN_EMAIL), true);

  assert.equal(verifiedGoogleIdentity(validClaims({ email_verified: 'false' }), CLIENT_ID), null);
  assert.equal(verifiedGoogleIdentity(validClaims(), 'different-client'), null);
  assert.equal(isAdminGoogleIdentity(identity, 'other@example.test'), false);
  assert.equal(isAdminGoogleIdentity({ email: ADMIN_EMAIL, emailVerified: false }, ADMIN_EMAIL), false);
  assert.equal(isAdminGoogleIdentity({ email: ADMIN_EMAIL }, ADMIN_EMAIL), false);
});

test('verified administrator can start and reset; regular players cannot', () => {
  const identity = verifiedGoogleIdentity(validClaims(), CLIENT_ID);
  const game = new Game();
  const admin = game.joinGoogle(identity.sub, identity.given, identity.email);
  const player = game.joinGoogle('regular-player-sub', 'Jugador', 'player@example.test');
  admin.isAdmin = isAdminGoogleIdentity(identity, ADMIN_EMAIL);
  player.isAdmin = isAdminGoogleIdentity(
    { email: player.googleEmail, emailVerified: true },
    ADMIN_EMAIL,
  );

  assert.equal(game.start(player), 'No tenés permiso para iniciar la partida');
  assert.equal(game.started, false);
  assert.equal(game.start(admin), null);
  assert.equal(game.started, true);
  assert.equal(game.reset(player), 'Solo el administrador puede iniciar una partida nueva');
  assert.equal(game.started, true);
  assert.equal(game.reset(admin), null);
  assert.equal(game.started, false);
});
