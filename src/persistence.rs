use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const SAVE_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SaveData {
    pub version: u32,
    pub best_score: u64,
    pub best_distance_meters: f32,
    pub best_deliveries: u32,
    pub total_distance_meters: f32,
    pub total_deliveries: u32,
    pub total_runs: u32,
    pub last_seed: u32,
}

impl Default for SaveData {
    fn default() -> Self {
        Self {
            version: SAVE_VERSION,
            best_score: 0,
            best_distance_meters: 0.0,
            best_deliveries: 0,
            total_distance_meters: 0.0,
            total_deliveries: 0,
            total_runs: 0,
            last_seed: 0x5EED,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct RunSummary {
    pub score: u64,
    pub distance_meters: f32,
    pub deliveries: u32,
    pub seed: u32,
}

#[derive(Debug, Clone)]
pub struct RecordRunResult {
    pub data: SaveData,
    pub is_new_best_score: bool,
    pub is_new_best_distance: bool,
    pub is_new_best_deliveries: bool,
}

/// Resolves the XDG-compliant native Linux save path:
/// `$XDG_DATA_HOME/nightdrive/save.json` or `~/.local/share/nightdrive/save.json`.
pub fn default_linux_save_path() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        if !xdg.trim().is_empty() {
            return PathBuf::from(xdg).join("nightdrive").join("save.json");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("nightdrive")
            .join("save.json");
    }
    PathBuf::from("nightdrive_save.json")
}

/// Native Linux JSON persistence for NightDrive run records and lifetime statistics.
#[derive(Debug, Clone)]
pub struct SaveSystem {
    path: PathBuf,
    cached: SaveData,
}

impl SaveSystem {
    pub fn open_default() -> Self {
        Self::open(default_linux_save_path())
    }

    pub fn open(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let cached = Self::load_from_disk(&path);
        Self { path, cached }
    }

    fn load_from_disk(path: &Path) -> SaveData {
        let Ok(raw) = fs::read_to_string(path) else {
            return SaveData::default();
        };
        let Ok(mut parsed) = serde_json::from_str::<SaveData>(&raw) else {
            return SaveData::default();
        };
        if parsed.version != SAVE_VERSION {
            return SaveData::default();
        }
        if !parsed.best_distance_meters.is_finite() || parsed.best_distance_meters < 0.0 {
            parsed.best_distance_meters = 0.0;
        }
        if !parsed.total_distance_meters.is_finite() || parsed.total_distance_meters < 0.0 {
            parsed.total_distance_meters = 0.0;
        }
        parsed
    }

    pub fn data(&self) -> &SaveData {
        &self.cached
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn save(&self) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(&self.cached) {
            let _ = fs::write(&self.path, json);
        }
    }

    pub fn record_run(&mut self, summary: RunSummary) -> RecordRunResult {
        let distance = if summary.distance_meters.is_finite() && summary.distance_meters > 0.0 {
            summary.distance_meters
        } else {
            0.0
        };

        let is_new_best_score = summary.score > self.cached.best_score;
        let is_new_best_distance = distance > self.cached.best_distance_meters;
        let is_new_best_deliveries = summary.deliveries > self.cached.best_deliveries;

        self.cached.best_score = self.cached.best_score.max(summary.score);
        self.cached.best_distance_meters = self.cached.best_distance_meters.max(distance);
        self.cached.best_deliveries = self.cached.best_deliveries.max(summary.deliveries);
        self.cached.total_distance_meters += distance;
        self.cached.total_deliveries += summary.deliveries;
        self.cached.total_runs += 1;
        self.cached.last_seed = summary.seed;

        self.save();
        RecordRunResult {
            data: self.cached.clone(),
            is_new_best_score,
            is_new_best_distance,
            is_new_best_deliveries,
        }
    }

    pub fn reset(&mut self) -> SaveData {
        self.cached = SaveData::default();
        let _ = fs::remove_file(&self.path);
        self.cached.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_save_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "nightdrive_test_{}_{}.json",
            std::process::id(),
            name
        ))
    }

    #[test]
    fn saves_reloads_and_tracks_records() {
        let path = temp_save_path("records");
        let _ = fs::remove_file(&path);

        let mut sys = SaveSystem::open(&path);
        assert_eq!(sys.data().best_score, 0);

        let r1 = sys.record_run(RunSummary {
            score: 1200,
            distance_meters: 450.5,
            deliveries: 2,
            seed: 42,
        });
        assert!(r1.is_new_best_score);
        assert!(r1.is_new_best_distance);
        assert!(r1.is_new_best_deliveries);

        let r2 = sys.record_run(RunSummary {
            score: 800,
            distance_meters: 600.0,
            deliveries: 1,
            seed: 99,
        });
        assert!(!r2.is_new_best_score);
        assert!(r2.is_new_best_distance);
        assert!(!r2.is_new_best_deliveries);
        assert_eq!(r2.data.total_runs, 2);
        assert_eq!(r2.data.total_deliveries, 3);

        let reloaded = SaveSystem::open(&path);
        assert_eq!(reloaded.data(), sys.data());

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn recovers_from_corrupted_json() {
        let path = temp_save_path("corrupt");
        fs::write(&path, "{broken json").unwrap();
        let sys = SaveSystem::open(&path);
        assert_eq!(*sys.data(), SaveData::default());
        let _ = fs::remove_file(&path);
    }
}
