use crate::models::AppState;
use crate::storage::AppStateStore;
use tauri::State;

#[tauri::command]
pub fn get_state(store: State<'_, AppStateStore>) -> Result<AppState, String> {
    store.update(|_| Ok(false))
}

#[tauri::command]
pub fn log_reps(
    store: State<'_, AppStateStore>,
    exercise: String,
    delta: i32,
) -> Result<AppState, String> {
    store.update(|state| {
        state.log_reps(&exercise, delta)?;
        Ok(true)
    })
}

#[tauri::command]
pub fn log_run(store: State<'_, AppStateStore>, delta_km: f64) -> Result<AppState, String> {
    store.update(|state| {
        state.log_run(delta_km)?;
        Ok(true)
    })
}

#[tauri::command]
pub fn toggle_habit(store: State<'_, AppStateStore>, habit: String) -> Result<AppState, String> {
    store.update(|state| {
        state.toggle_habit(&habit)?;
        Ok(true)
    })
}

#[tauri::command]
pub fn set_difficulty(store: State<'_, AppStateStore>, tier: String) -> Result<AppState, String> {
    store.update(|state| {
        state.set_difficulty(&tier)?;
        Ok(true)
    })
}

#[tauri::command]
pub fn reset_today(store: State<'_, AppStateStore>) -> Result<AppState, String> {
    store.update(|state| {
        state.reset_today();
        Ok(true)
    })
}
