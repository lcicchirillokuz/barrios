'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildMap } = require('./map');
const { Game } = require('./game');

test('special auction lots include all landmarks and one distinct rail lot per city', () => {
  const map = buildMap();
  assert.equal(map.specialLots.filter(lot => lot.kind === 'hotel').length, 17);
  assert.equal(map.specialLots.filter(lot => lot.kind === 'rail').length, map.cities.length);
  assert.equal(new Set(map.specialLots.map(lot => lot.cell)).size, map.specialLots.length);
  assert(map.specialLots.every(lot => map.cells[lot.cell]));
});

test('the game stays paused until an admin starts it and the first auction waits one game hour', () => {
  const game = new Game();
  const player = game.joinGuest('Administrador');
  const auctions = [...game.auctions].sort((a, b) => a.opensAt - b.opensAt);

  assert.equal(auctions[0].opensAt, 3600);
  assert.equal(auctions[1].opensAt - auctions[0].opensAt, 6000);
  game.tick();
  assert.equal(game.time, 0);
  assert.notEqual(game.start(player), null);
  player.isAdmin = true;
  assert.equal(game.start(player), null);
  assert.notEqual(game.start(player), null);
  game.time = auctions[0].opensAt - 1;
  game.tick();
  assert.equal(auctions[0].status, 'open');

  const saved = game.save();
  assert.equal(saved.started, true);
  assert.equal(new Game(saved).started, true);
});

test('legacy saves migrate upcoming auctions to the new schedule and wait for an admin', () => {
  const game = new Game();
  const legacy = game.save();
  delete legacy.started;
  legacy.time = 120;
  legacy.auctions = legacy.auctions.map((auction, index) => ({ ...auction, opensAt: (index + 1) * 60 }));
  const restored = new Game(legacy);

  assert.equal(restored.started, false);
  assert.equal(restored.auctions[0].opensAt, 3600);
  assert.equal(restored.auctions[1].opensAt, 9600);
});

test('bids reserve and refund money, settle after idle time, and allow the winner to build', () => {
  const game = new Game();
  const first = game.joinGuest('Primera');
  const second = game.joinGuest('Segunda');
  first.isAdmin = true;
  assert.equal(game.start(first), null);
  first.money = second.money = 100000;
  const auction = game.auctions.find(item => item.kind === 'hotel');

  assert.notEqual(game.buy(first, auction.cell), null);
  assert.notEqual(game.bid(first, auction.id), null);
  game.time = auction.opensAt - 1;
  game.tick();
  assert.equal(game.bid(first, auction.id), null);
  const firstBalance = first.money;
  assert.equal(game.bid(second, auction.id), null);
  assert.equal(first.money, firstBalance + 25000);
  assert.equal(auction.bid, 27000);

  game.time = auction.endsAt - 1;
  game.tick();
  assert.equal(auction.status, 'closed');
  assert.equal(game.owner[auction.cell], second.id);
  second.money = game.buildCost(auction.cell, 'hotel_especial') + 1;
  assert.equal(game.build(second, auction.cell, 'hotel_especial'), null);
  assert(game.cellIncome(auction.cell) > 0);

  const saved = game.save();
  delete saved.auctions;
  const restored = new Game(saved);
  assert.notEqual(restored.auctions[0].cell, auction.cell);
  assert.equal(restored.owner[auction.cell], second.id);
});

test('rail auctions award one buildable city lot', () => {
  const game = new Game();
  const player = game.joinGuest('Ferrocarril');
  player.isAdmin = true;
  assert.equal(game.start(player), null);
  player.money = 1000000;
  const auction = game.auctions.find(item => item.kind === 'rail');

  game.time = auction.opensAt - 1;
  game.tick();
  assert.equal(game.bid(player, auction.id), null);
  game.time = auction.endsAt - 1;
  game.tick();
  assert.equal(game.owner[auction.cell], player.id);
  assert.notEqual(game.build(player, auction.cell, 'hotel_especial'), null);
  player.money = game.buildCost(auction.cell, 'ferrocarril') + 1;
  assert.equal(game.build(player, auction.cell, 'ferrocarril'), null);
});
