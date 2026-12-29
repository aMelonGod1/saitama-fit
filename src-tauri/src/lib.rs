pub mod commands;
pub mod models;
pub mod storage;

use storage::AppStateStore;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let state_path = data_dir.join("saitama_state.json");
            let initial_state = storage::load_state(&state_path);
            app.manage(AppStateStore::new(state_path, initial_state));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::log_reps,
            commands::log_run,
            commands::toggle_habit,
            commands::set_difficulty,
            commands::reset_today,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Saitama Fit");
}
