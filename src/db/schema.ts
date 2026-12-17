import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').default('user').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const tournaments = pgTable('tournaments', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  gameTitle: text('game_title').notNull(),
  season: text('season').notNull(),
  defaultBudget: integer('default_budget').notNull().default(10000),
  rosterLimit: integer('roster_limit').notNull().default(15),
  pickTimerSeconds: integer('pick_timer_seconds').notNull().default(30),
  status: text('status').notNull().default('upcoming'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  tournamentId: text('tournament_id')
    .references(() => tournaments.id)
    .notNull(),
  name: text('name').notNull(),
  shortCode: text('short_code').notNull(),
  captainName: text('captain_name').notNull(),
  budget: integer('budget').notNull(),
  budgetSpent: integer('budget_spent').notNull().default(0),
  accentColor: text('accent_color').notNull().default('#E11D2E'),
  poolGroup: text('pool_group'),
  points: integer('points').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
});

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  tournamentId: text('tournament_id')
    .references(() => tournaments.id)
    .notNull(),
  name: text('name').notNull(),
  ign: text('ign').notNull(),
  role: text('role').notNull(),
  tier: text('tier').notNull(),
  division: integer('division'),
  rating: integer('rating'),
  basePrice: integer('base_price').notNull().default(100),
  soldPrice: integer('sold_price').notNull().default(0),
  status: text('status').notNull().default('available'),
  soldToTeamId: text('sold_to_team_id'),
  soldToTeamName: text('sold_to_team_name'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const syncLogs = pgTable('sync_logs', {
  id: serial('id').primaryKey(),
  syncType: text('sync_type').notNull(),
  status: text('status').notNull(),
  documentsSynced: integer('documents_synced').notNull().default(0),
  details: text('details'),
  performedBy: text('performed_by'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const tournamentsRelations = relations(tournaments, ({ many }) => ({
  teams: many(teams),
  players: many(players),
}));

export const teamsRelations = relations(teams, ({ one }) => ({
  tournament: one(tournaments, {
    fields: [teams.tournamentId],
    references: [tournaments.id],
  }),
}));

export const playersRelations = relations(players, ({ one }) => ({
  tournament: one(tournaments, {
    fields: [players.tournamentId],
    references: [tournaments.id],
  }),
}));
