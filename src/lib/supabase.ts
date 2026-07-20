import { createClient } from '@supabase/supabase-js';

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface StaffApplication {
  id?: string;
  discord_username: string;
  discord_id: string;
  roblox_username: string;
  roblox_id: string;
  age_confirmed: boolean;
  gender: string;
  timezone: string;
  why_join: string;
  prior_experience: string;
  scenario_response: string;
  weekly_hours: string;
  additional_info?: string;
  status?: string;
  notes?: string | null;
  created_at?: string;
  reviewed_by_discord_id?: string | null;
  reviewed_by_discord_username?: string | null;
  reviewed_at?: string | null;
  deleted_at?: string | null;
  deleted_by_discord_id?: string | null;
  deleted_by_discord_username?: string | null;
  notified_at?: string | null;
  // Present once an application is submitted against a dynamic form
  // (see application_forms/application_questions below). Existing rows
  // and the current hardcoded form leave these null/undefined.
  form_id?: string | null;
  answers?: Record<string, QuestionAnswerValue> | null;
}

// Mirrors the `type` CHECK constraint on application_questions.
export type QuestionType =
  | 'short_text'
  | 'paragraph'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'scale';

// Shape of `application_questions.config`, one variant per QuestionType.
// Nothing in config is required — a freshly created question can have
// an empty config (`{}`) until an admin fills in its options/limits.
export interface QuestionConfig {
  // short_text / paragraph
  min_length?: number;
  max_length?: number;
  placeholder?: string;
  // multiple_choice / checkboxes / dropdown
  options?: string[];
  // checkboxes only
  min_select?: number;
  max_select?: number;
  // scale only
  min?: number;
  max?: number;
  min_label?: string;
  max_label?: string;
}

// An applicant's answer to a single question, keyed by question id in
// StaffApplication.answers. Shape depends on the question's type:
// short_text/paragraph/dropdown/multiple_choice -> string, checkboxes ->
// string[], scale -> number.
export type QuestionAnswerValue = string | string[] | number;

export interface ApplicationQuestion {
  id: string;
  form_id: string;
  type: QuestionType;
  label: string;
  help_text: string | null;
  required: boolean;
  sort_order: number;
  config: QuestionConfig;
  created_at?: string;
  updated_at?: string;
}

export interface ApplicationForm {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  is_open: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

// One row per toggle, keyed by a stable slug (e.g. "applications_open").
// Read publicly by the frontend; only admins can flip `enabled`.
export interface FeatureFlag {
  key: string;
  enabled: boolean;
  label: string;
  description: string | null;
  created_at?: string;
  updated_at?: string;
}
// One row per form, holding the accept/reject Discord DM wording used
// by the notify-applicant Edge Function. Message text may contain
// {{discord_username}} / {{form_name}} placeholders, substituted at
// send time.
export interface ApplicationDmTemplate {
  id: string;
  form_id: string;
  accept_title: string;
  accept_message: string;
  reject_title: string;
  reject_message: string;
  created_at?: string;
  updated_at?: string;
}
