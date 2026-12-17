//! Pure geometry for keeping the widget on a connected monitor.
//! All values are physical pixels; covered by the unit tests below.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, w: i32, h: i32) -> Self {
        Self { x, y, w, h }
    }

    fn right(&self) -> i64 {
        self.x as i64 + self.w as i64
    }

    fn bottom(&self) -> i64 {
        self.y as i64 + self.h as i64
    }

    fn area(&self) -> i64 {
        self.w.max(0) as i64 * self.h.max(0) as i64
    }

    fn contains(&self, px: i64, py: i64) -> bool {
        px >= self.x as i64 && px < self.right() && py >= self.y as i64 && py < self.bottom()
    }

    fn intersection_area(&self, other: &Rect) -> i64 {
        let w = self.right().min(other.right()) - (self.x as i64).max(other.x as i64);
        let h = self.bottom().min(other.bottom()) - (self.y as i64).max(other.y as i64);
        if w <= 0 || h <= 0 {
            0
        } else {
            w * h
        }
    }
}

/// The widget counts as reachable when its drag handle (top `grab_h` px, horizontally
/// centred) sits inside a monitor's work area and at least half of it is visible.
/// Anything less and the user may not be able to find or drag it back.
pub fn is_reachable(win: Rect, work_areas: &[Rect], grab_h: i32) -> bool {
    if win.w <= 0 || win.h <= 0 || work_areas.is_empty() {
        return false;
    }
    let handle_x = win.x as i64 + win.w as i64 / 2;
    let handle_y = win.y as i64 + (grab_h.max(1) as i64 / 2).min(win.h as i64 - 1);
    let handle_ok = work_areas.iter().any(|a| a.contains(handle_x, handle_y));
    let visible: i64 = work_areas.iter().map(|a| a.intersection_area(&win)).sum();
    handle_ok && visible * 2 >= win.area()
}

/// Top-right corner of a work area with `margin` px of breathing room.
pub fn top_right(work: Rect, win_w: i32, margin: i32) -> (i32, i32) {
    let x = work.right() - win_w as i64 - margin as i64;
    let y = work.y as i64 + margin as i64;
    (x.max(work.x as i64) as i32, y as i32)
}

/// Move `win` the minimum distance needed to fit inside `work` (used after the widget grows).
pub fn clamp_into(win: Rect, work: Rect) -> (i32, i32) {
    let max_x = (work.right() - win.w as i64).max(work.x as i64);
    let max_y = (work.bottom() - win.h as i64).max(work.y as i64);
    let x = (win.x as i64).clamp(work.x as i64, max_x);
    let y = (win.y as i64).clamp(work.y as i64, max_y);
    (x as i32, y as i32)
}

/// Index of the work area that holds most of `win` (the monitor the widget is "on").
pub fn best_area(win: Rect, work_areas: &[Rect]) -> Option<usize> {
    work_areas
        .iter()
        .enumerate()
        .map(|(i, a)| (i, a.intersection_area(&win)))
        .filter(|(_, overlap)| *overlap > 0)
        .max_by_key(|(_, overlap)| *overlap)
        .map(|(i, _)| i)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Primary 1920x1080 with a 48px taskbar; secondary 2560x1440 to the right.
    const PRIMARY: Rect = Rect::new(0, 0, 1920, 1032);
    const SECONDARY: Rect = Rect::new(1920, 0, 2560, 1392);

    #[test]
    fn window_on_primary_is_reachable() {
        assert!(is_reachable(Rect::new(1576, 24, 320, 400), &[PRIMARY], 48));
    }

    #[test]
    fn window_on_disconnected_monitor_is_not_reachable() {
        let w = Rect::new(2500, 100, 320, 400);
        assert!(is_reachable(w, &[PRIMARY, SECONDARY], 48));
        assert!(!is_reachable(w, &[PRIMARY], 48));
    }

    #[test]
    fn window_above_screen_is_not_reachable() {
        assert!(!is_reachable(Rect::new(100, -300, 320, 400), &[PRIMARY], 48));
    }

    #[test]
    fn mostly_offscreen_window_is_not_reachable() {
        // handle inside but only a sliver visible
        assert!(!is_reachable(Rect::new(1800, 900, 320, 400), &[PRIMARY], 48));
    }

    #[test]
    fn window_straddling_two_monitors_is_reachable() {
        assert!(is_reachable(Rect::new(1800, 100, 320, 400), &[PRIMARY, SECONDARY], 48));
    }

    #[test]
    fn handle_under_taskbar_is_not_reachable() {
        assert!(!is_reachable(Rect::new(500, 1040, 320, 240), &[PRIMARY], 48));
    }

    #[test]
    fn monitor_left_of_primary_with_negative_coords() {
        let left = Rect::new(-1920, 0, 1920, 1040);
        assert!(is_reachable(Rect::new(-400, 50, 320, 400), &[left, PRIMARY], 48));
    }

    #[test]
    fn top_right_uses_margin() {
        assert_eq!(top_right(PRIMARY, 320, 24), (1576, 24));
        // scaled 150%: 480px wide window, 36px margin
        assert_eq!(top_right(Rect::new(0, 0, 2880, 1650), 480, 36), (2364, 36));
    }

    #[test]
    fn clamp_moves_grown_window_up() {
        assert_eq!(clamp_into(Rect::new(1576, 800, 320, 640), PRIMARY), (1576, 392));
        assert_eq!(clamp_into(Rect::new(1700, 10, 320, 400), PRIMARY), (1600, 10));
        assert_eq!(clamp_into(Rect::new(10, 10, 320, 400), PRIMARY), (10, 10));
    }

    #[test]
    fn best_area_prefers_largest_overlap() {
        assert_eq!(best_area(Rect::new(1700, 0, 320, 400), &[PRIMARY, SECONDARY]), Some(0));
        assert_eq!(best_area(Rect::new(1850, 0, 320, 400), &[PRIMARY, SECONDARY]), Some(1));
        assert_eq!(best_area(Rect::new(9000, 0, 320, 400), &[PRIMARY, SECONDARY]), None);
    }
}
