use crate::models::AppState;
use chrono::Local;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct AppStateStore {
    path: PathBuf,
    state: Mutex<AppState>,
}

impl AppStateStore {
    pub fn new(path: PathBuf, state: AppState) -> Self {
        Self {
            path,
            state: Mutex::new(state),
        }
    }

    pub fn update<F>(&self, mutate: F) -> Result<AppState, String>
    where
        F: FnOnce(&mut AppState) -> Result<bool, String>,
    {
        let mut guard = self
            .state
            .lock()
            .map_err(|_| "Failed to acquire state lock".to_string())?;

        let today = Local::now().date_naive();
        let rolled_over = guard.rollover_to(today);
        let modified = mutate(&mut guard)?;

        if rolled_over || modified {
            save_state(&self.path, &guard)?;
        }

        Ok(guard.clone())
    }
}

pub fn load_state(path: &Path) -> AppState {
    let mut state = match fs::read_to_string(path) {
        Ok(contents) => serde_json::from_str::<AppState>(&contents).unwrap_or_default(),
        Err(_) => AppState::default(),
    };

    let today = Local::now().date_naive();
    let rolled = state.rollover_to(today);
    state.recalculate_derived();

    if rolled {
        let _ = save_state(path, &state);
    }

    state
}

pub fn save_state(path: &Path, state: &AppState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    }

    let json = serde_json::to_string_pretty(state)
        .map_err(|e| format!("Failed to serialize state: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, &json).map_err(|e| format!("Failed to write temp state file: {e}"))?;

    if fs::rename(&tmp_path, path).is_err() {
        fs::write(path, &json).map_err(|e| format!("Failed to write state file: {e}"))?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_state_path(label: &str) -> PathBuf {
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        std::env::temp_dir().join(format!("saitama_fit_test_{label}_{pid}_{id}.json"))
    }

    #[test]
    fn test_save_and_load_roundtrip() {
        let path = temp_state_path("roundtrip");
        let today = Local::now().date_naive();
        let mut state = AppState::new_for_date(today);
        state.log_reps("pushups", 42).unwrap();
        state.log_run(3.5).unwrap();
        state.toggle_habit("no_ac").unwrap();

        save_state(&path, &state).unwrap();
        let loaded = load_state(&path);

        assert_eq!(loaded.today.pushups, 42);
        assert_eq!(loaded.today.run_km, 3.5);
        assert!(loaded.today.no_ac);
        assert_eq!(loaded.total_pushups, 42);
        assert_eq!(loaded.total_run_km, 3.5);

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn test_load_missing_or_corrupt_file_returns_default() {
        let missing = temp_state_path("missing");
        let _ = fs::remove_file(&missing);
        let state = load_state(&missing);
        assert_eq!(state.today.pushups, 0);
        assert_eq!(state.hero_rank, "C-Class");

        let corrupt = temp_state_path("corrupt");
        fs::write(&corrupt, "{ not valid json").unwrap();
        let recovered = load_state(&corrupt);
        assert_eq!(recovered.today.pushups, 0);
        assert_eq!(recovered.targets.pushups, 100);

        let _ = fs::remove_file(&corrupt);
    }

    #[test]
    fn test_load_triggers_rollover_for_past_date() {
        let path = temp_state_path("rollover");
        let past = NaiveDate::from_ymd_opt(2025, 1, 1).unwrap();
        let mut state = AppState::new_for_date(past);
        state.log_reps("pushups", 100).unwrap();
        state.log_reps("situps", 100).unwrap();
        state.log_reps("squats", 100).unwrap();
        state.log_run(10.0).unwrap();

        save_state(&path, &state).unwrap();
        let loaded = load_state(&path);

        assert_eq!(loaded.today.pushups, 0);
        assert_eq!(loaded.history.len(), 1);
        assert_eq!(loaded.history[0].date, "2025-01-01");
        assert!(loaded.history[0].completed);
        assert_eq!(loaded.total_days_completed, 1);

        let _ = fs::remove_file(&path);
    }
}
