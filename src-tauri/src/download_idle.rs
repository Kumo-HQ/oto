// Read elapsed inactivity only. No keyboard, mouse or window contents are collected.
#[tauri::command]
pub fn download_idle() -> bool {
    idle_seconds().is_some_and(|seconds| seconds >= 300.0)
}

#[cfg(windows)]
fn idle_seconds() -> Option<f64> {
    #[repr(C)]
    struct LastInput {
        size: u32,
        tick: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(info: *mut LastInput) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }
    let mut info = LastInput {
        size: std::mem::size_of::<LastInput>() as u32,
        tick: 0,
    };
    // Both values use the same 32-bit millisecond clock, which wraps after 49 days.
    unsafe {
        if GetLastInputInfo(&mut info) == 0 {
            return None;
        }
        Some(GetTickCount().wrapping_sub(info.tick) as f64 / 1000.0)
    }
}

#[cfg(target_os = "macos")]
fn idle_seconds() -> Option<f64> {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
    }
    // Combined session state, any input event.
    let seconds = unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) };
    seconds.is_finite().then_some(seconds)
}

#[cfg(not(any(windows, target_os = "macos")))]
fn idle_seconds() -> Option<f64> {
    None
}
