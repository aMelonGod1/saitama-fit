use chrono::{Local, NaiveDate};
use serde::{Deserialize, Serialize};

pub const MAX_HISTORY_DAYS: usize = 30;
pub const LIMITER_TARGET_DAYS: f64 = 1095.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DifficultyTier {
    Beginner,
    ClassC,
    ClassB,
    Saitama,
    LimiterBroken,
}

impl Default for DifficultyTier {
    fn default() -> Self {
        Self::Saitama
    }
}

impl DifficultyTier {
    pub fn from_str_tier(tier: &str) -> Result<Self, String> {
        match tier {
            "beginner" => Ok(Self::Beginner),
            "class_c" => Ok(Self::ClassC),
            "class_b" => Ok(Self::ClassB),
            "saitama" => Ok(Self::Saitama),
            "limiter_broken" => Ok(Self::LimiterBroken),
            _ => Err(format!("Unknown difficulty tier: {tier}")),
        }
    }

    pub fn targets(self) -> DailyTargets {
        match self {
            Self::Beginner => DailyTargets {
                pushups: 25,
                situps: 25,
                squats: 25,
                run_km: 2.5,
            },
            Self::ClassC => DailyTargets {
                pushups: 50,
                situps: 50,
                squats: 50,
                run_km: 5.0,
            },
            Self::ClassB => DailyTargets {
                pushups: 75,
                situps: 75,
                squats: 75,
                run_km: 7.5,
            },
            Self::Saitama => DailyTargets {
                pushups: 100,
                situps: 100,
                squats: 100,
                run_km: 10.0,
            },
            Self::LimiterBroken => DailyTargets {
                pushups: 150,
                situps: 150,
                squats: 150,
                run_km: 15.0,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyTargets {
    pub pushups: u32,
    pub situps: u32,
    pub squats: u32,
    pub run_km: f64,
}

impl Default for DailyTargets {
    fn default() -> Self {
        DifficultyTier::Saitama.targets()
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayProgress {
    pub pushups: u32,
    pub situps: u32,
    pub squats: u32,
    pub run_km: f64,
    pub no_ac: bool,
    pub banana_breakfast: bool,
    pub three_meals: bool,
    pub completed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub date: String,
    pub pushups: u32,
    pub situps: u32,
    pub squats: u32,
    pub run_km: f64,
    pub completed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    pub today_date: String,
    pub difficulty: DifficultyTier,
    pub targets: DailyTargets,
    pub today: TodayProgress,
    pub streak: u32,
    pub best_streak: u32,
    pub total_days_completed: u32,
    pub total_pushups: u64,
    pub total_situps: u64,
    pub total_squats: u64,
    pub total_run_km: f64,
    pub hero_rank: String,
    pub limiter_percent: f64,
    pub history: Vec<HistoryEntry>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new_for_date(Local::now().date_naive())
    }
}

impl AppState {
    pub fn new_for_date(date: NaiveDate) -> Self {
        let difficulty = DifficultyTier::Saitama;
        Self {
            today_date: format_date(date),
            difficulty,
            targets: difficulty.targets(),
            today: TodayProgress::default(),
            streak: 0,
            best_streak: 0,
            total_days_completed: 0,
            total_pushups: 0,
            total_situps: 0,
            total_squats: 0,
            total_run_km: 0.0,
            hero_rank: compute_hero_rank(0).to_string(),
            limiter_percent: 0.0,
            history: Vec::new(),
        }
    }

    /// Rolls over `today` into `history` if `current_date` is strictly after `self.today_date`.
    /// Returns `true` if a rollover occurred.
    pub fn rollover_to(&mut self, current_date: NaiveDate) -> bool {
        let stored_date = match NaiveDate::parse_from_str(&self.today_date, "%Y-%m-%d") {
            Ok(d) => d,
            Err(_) => {
                self.today_date = format_date(current_date);
                self.recalculate_derived();
                return true;
            }
        };

        if current_date <= stored_date {
            return false;
        }

        let entry = HistoryEntry {
            date: self.today_date.clone(),
            pushups: self.today.pushups,
            situps: self.today.situps,
            squats: self.today.squats,
            run_km: self.today.run_km,
            completed: self.today.completed,
        };
        self.history.push(entry);
        if self.history.len() > MAX_HISTORY_DAYS {
            let excess = self.history.len() - MAX_HISTORY_DAYS;
            self.history.drain(0..excess);
        }

        let days_gap = (current_date - stored_date).num_days();
        if days_gap > 1 || !self.today.completed {
            self.streak = 0;
        }

        self.today = TodayProgress::default();
        self.today_date = format_date(current_date);
        self.recalculate_derived();
        true
    }

    pub fn log_reps(&mut self, exercise: &str, delta: i32) -> Result<(), String> {
        let (today_field, total_field) = match exercise {
            "pushups" => (&mut self.today.pushups, &mut self.total_pushups),
            "situps" => (&mut self.today.situps, &mut self.total_situps),
            "squats" => (&mut self.today.squats, &mut self.total_squats),
            _ => return Err(format!("Unknown exercise: {exercise}")),
        };

        let old_val = *today_field as i64;
        let new_val = (old_val + delta as i64).clamp(0, u32::MAX as i64);
        let actual_delta = new_val - old_val;

        *today_field = new_val as u32;
        *total_field = (*total_field as i64 + actual_delta).max(0) as u64;

        self.sync_completion();
        Ok(())
    }

    pub fn log_run(&mut self, delta_km: f64) -> Result<(), String> {
        if !delta_km.is_finite() {
            return Err("Invalid run distance".to_string());
        }

        let old_km = self.today.run_km;
        let new_km = round2((old_km + delta_km).max(0.0));
        let actual_delta = new_km - old_km;

        self.today.run_km = new_km;
        self.total_run_km = round2((self.total_run_km + actual_delta).max(0.0));

        self.sync_completion();
        Ok(())
    }

    pub fn toggle_habit(&mut self, habit: &str) -> Result<(), String> {
        match habit {
            "no_ac" => self.today.no_ac = !self.today.no_ac,
            "banana_breakfast" => self.today.banana_breakfast = !self.today.banana_breakfast,
            "three_meals" => self.today.three_meals = !self.today.three_meals,
            _ => return Err(format!("Unknown habit: {habit}")),
        }
        Ok(())
    }

    pub fn set_difficulty(&mut self, tier: &str) -> Result<(), String> {
        let parsed = DifficultyTier::from_str_tier(tier)?;
        self.difficulty = parsed;
        self.targets = parsed.targets();
        self.sync_completion();
        Ok(())
    }

    pub fn reset_today(&mut self) {
        self.total_pushups = self.total_pushups.saturating_sub(self.today.pushups as u64);
        self.total_situps = self.total_situps.saturating_sub(self.today.situps as u64);
        self.total_squats = self.total_squats.saturating_sub(self.today.squats as u64);
        self.total_run_km = round2((self.total_run_km - self.today.run_km).max(0.0));

        if self.today.completed {
            self.total_days_completed = self.total_days_completed.saturating_sub(1);
            self.streak = self.streak.saturating_sub(1);
        }

        self.today = TodayProgress::default();
        self.recalculate_derived();
    }

    fn sync_completion(&mut self) {
        let was_completed = self.today.completed;
        let is_now_completed = self.today.pushups >= self.targets.pushups
            && self.today.situps >= self.targets.situps
            && self.today.squats >= self.targets.squats
            && (self.today.run_km + 1e-6) >= self.targets.run_km;

        self.today.completed = is_now_completed;

        if !was_completed && is_now_completed {
            self.total_days_completed = self.total_days_completed.saturating_add(1);
            self.streak = self.streak.saturating_add(1);
            if self.streak > self.best_streak {
                self.best_streak = self.streak;
            }
        } else if was_completed && !is_now_completed {
            self.total_days_completed = self.total_days_completed.saturating_sub(1);
            self.streak = self.streak.saturating_sub(1);
        }

        self.recalculate_derived();
    }

    pub fn recalculate_derived(&mut self) {
        self.hero_rank = compute_hero_rank(self.total_days_completed).to_string();
        self.limiter_percent = compute_limiter_percent(self.total_days_completed);
    }
}

pub fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

pub fn format_date(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn compute_hero_rank(total_days_completed: u32) -> &'static str {
    match total_days_completed {
        0..=6 => "C-Class",
        7..=29 => "B-Class",
        30..=89 => "A-Class",
        90..=364 => "S-Class",
        _ => "One Punch",
    }
}

pub fn compute_limiter_percent(total_days_completed: u32) -> f64 {
    round2((total_days_completed as f64 / LIMITER_TARGET_DAYS) * 100.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    fn complete_day(state: &mut AppState) {
        let t = state.targets.clone();
        state.log_reps("pushups", t.pushups as i32).unwrap();
        state.log_reps("situps", t.situps as i32).unwrap();
        state.log_reps("squats", t.squats as i32).unwrap();
        state.log_run(t.run_km).unwrap();
    }

    #[test]
    fn test_difficulty_scaling() {
        let mut state = AppState::new_for_date(d(2026, 1, 1));
        assert_eq!(state.targets.pushups, 100);
        assert_eq!(state.targets.run_km, 10.0);

        state.set_difficulty("beginner").unwrap();
        assert_eq!(state.targets.pushups, 25);
        assert_eq!(state.targets.situps, 25);
        assert_eq!(state.targets.squats, 25);
        assert_eq!(state.targets.run_km, 2.5);

        state.set_difficulty("class_c").unwrap();
        assert_eq!(state.targets.pushups, 50);
        assert_eq!(state.targets.run_km, 5.0);

        state.set_difficulty("class_b").unwrap();
        assert_eq!(state.targets.pushups, 75);
        assert_eq!(state.targets.run_km, 7.5);

        state.set_difficulty("limiter_broken").unwrap();
        assert_eq!(state.targets.pushups, 150);
        assert_eq!(state.targets.run_km, 15.0);

        assert!(state.set_difficulty("invalid_tier").is_err());
    }

    #[test]
    fn test_clamping_and_rounding() {
        let mut state = AppState::new_for_date(d(2026, 1, 1));

        state.log_reps("pushups", -50).unwrap();
        assert_eq!(state.today.pushups, 0);
        assert_eq!(state.total_pushups, 0);

        state.log_reps("pushups", 25).unwrap();
        state.log_reps("pushups", -10).unwrap();
        assert_eq!(state.today.pushups, 15);
        assert_eq!(state.total_pushups, 15);

        state.log_reps("pushups", -100).unwrap();
        assert_eq!(state.today.pushups, 0);
        assert_eq!(state.total_pushups, 0);

        state.log_run(-5.0).unwrap();
        assert_eq!(state.today.run_km, 0.0);
        assert_eq!(state.total_run_km, 0.0);

        state.log_run(1.116).unwrap();
        assert_eq!(state.today.run_km, 1.12);
        assert_eq!(state.total_run_km, 1.12);

        state.log_run(-0.555).unwrap();
        assert_eq!(state.today.run_km, 0.57);
        assert_eq!(state.total_run_km, 0.57);

        assert!(state.log_run(f64::NAN).is_err());
        assert!(state.log_run(f64::INFINITY).is_err());
        assert!(state.log_reps("burpees", 10).is_err());
    }

    #[test]
    fn test_day_rollover_and_streak() {
        let day1 = d(2026, 1, 1);
        let mut state = AppState::new_for_date(day1);

        // Day 1 complete
        complete_day(&mut state);
        assert!(state.today.completed);
        assert_eq!(state.streak, 1);
        assert_eq!(state.best_streak, 1);
        assert_eq!(state.total_days_completed, 1);

        // Same day rollover is a no-op
        assert!(!state.rollover_to(day1));
        assert_eq!(state.today.pushups, 100);

        // Next day rollover preserves streak
        let day2 = d(2026, 1, 2);
        assert!(state.rollover_to(day2));
        assert_eq!(state.today_date, "2026-01-02");
        assert_eq!(state.today.pushups, 0);
        assert!(!state.today.completed);
        assert_eq!(state.streak, 1);
        assert_eq!(state.history.len(), 1);
        assert_eq!(state.history[0].date, "2026-01-01");
        assert!(state.history[0].completed);

        // Complete day 2 -> streak 2
        complete_day(&mut state);
        assert_eq!(state.streak, 2);
        assert_eq!(state.best_streak, 2);
        assert_eq!(state.total_days_completed, 2);

        // Skip day 3, roll directly to day 4 -> streak resets to 0, best_streak remains 2
        let day4 = d(2026, 1, 4);
        assert!(state.rollover_to(day4));
        assert_eq!(state.streak, 0);
        assert_eq!(state.best_streak, 2);
        assert_eq!(state.history.len(), 2);

        // Leave day 4 incomplete and roll to day 5 -> streak stays 0
        state.log_reps("pushups", 50).unwrap();
        assert!(state.rollover_to(d(2026, 1, 5)));
        assert_eq!(state.streak, 0);
        assert!(!state.history.last().unwrap().completed);
    }

    #[test]
    fn test_history_capped_at_30_days() {
        let start = d(2026, 1, 1);
        let mut state = AppState::new_for_date(start);

        for offset in 1..=35 {
            complete_day(&mut state);
            state.rollover_to(start + Duration::days(offset));
        }

        assert_eq!(state.history.len(), MAX_HISTORY_DAYS);
        assert_eq!(state.history.first().unwrap().date, "2026-01-06");
        assert_eq!(state.history.last().unwrap().date, "2026-02-04");
        assert_eq!(state.streak, 35);
        assert_eq!(state.best_streak, 35);
    }

    #[test]
    fn test_hero_rank_and_limiter_percent() {
        assert_eq!(compute_hero_rank(0), "C-Class");
        assert_eq!(compute_hero_rank(6), "C-Class");
        assert_eq!(compute_hero_rank(7), "B-Class");
        assert_eq!(compute_hero_rank(29), "B-Class");
        assert_eq!(compute_hero_rank(30), "A-Class");
        assert_eq!(compute_hero_rank(89), "A-Class");
        assert_eq!(compute_hero_rank(90), "S-Class");
        assert_eq!(compute_hero_rank(364), "S-Class");
        assert_eq!(compute_hero_rank(365), "One Punch");

        assert_eq!(compute_limiter_percent(0), 0.0);
        assert_eq!(compute_limiter_percent(1095), 100.0);
        assert!(compute_limiter_percent(1200) > 100.0);
    }

    #[test]
    fn test_reset_today_and_habits() {
        let mut state = AppState::new_for_date(d(2026, 1, 1));
        complete_day(&mut state);
        state.toggle_habit("no_ac").unwrap();
        state.toggle_habit("banana_breakfast").unwrap();
        state.toggle_habit("three_meals").unwrap();
        assert!(state.today.no_ac);
        assert!(state.today.banana_breakfast);
        assert!(state.today.three_meals);
        assert!(state.toggle_habit("unknown").is_err());

        state.reset_today();
        assert_eq!(state.today.pushups, 0);
        assert_eq!(state.today.run_km, 0.0);
        assert!(!state.today.completed);
        assert!(!state.today.no_ac);
        assert_eq!(state.total_pushups, 0);
        assert_eq!(state.total_run_km, 0.0);
        assert_eq!(state.total_days_completed, 0);
        assert_eq!(state.streak, 0);
    }

    #[test]
    fn test_camel_case_json_serialization() {
        let state = AppState::new_for_date(d(2026, 1, 1));
        let json = serde_json::to_value(&state).unwrap();

        assert!(json.get("todayDate").is_some());
        assert!(json.get("bestStreak").is_some());
        assert!(json.get("totalDaysCompleted").is_some());
        assert!(json.get("totalPushups").is_some());
        assert!(json.get("totalSitups").is_some());
        assert!(json.get("totalSquats").is_some());
        assert!(json.get("totalRunKm").is_some());
        assert!(json.get("heroRank").is_some());
        assert!(json.get("limiterPercent").is_some());
        assert!(json["targets"].get("runKm").is_some());
        assert!(json["today"].get("noAc").is_some());
        assert!(json["today"].get("bananaBreakfast").is_some());
        assert!(json["today"].get("threeMeals").is_some());
    }
}
