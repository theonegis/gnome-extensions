// Run with gjs -m tests/order.js.
import * as Tray from '../trayApps.js';

function check(ok, message) {
    if (!ok)
        throw new Error(message);
}

const desktop = id => ({
    get_id: () => id + '.desktop',
    get_name: () => id,
    get_startup_wm_class: () => null,
    should_show: () => true,
});
const history = new Tray.TrayHistory([], ['A', 'B', 'C', 'D'].map(desktop));
check(history.add({names: ['A']}) === 'A.desktop', 'Return a stable ID for panel sorting');
history.add({names: ['B']});
history.add({names: ['C']});
history.add({names: ['file.py']});
const ids = saved => Tray.orderedTrayApps(history.apps, saved).map(a => a.desktop.get_id());
const saved = ['B.desktop', 'A.desktop', 'B.desktop', 'gone.desktop'];
check(ids(saved).join() === 'C.desktop,B.desktop,A.desktop', 'New first, remove duplicates and missing apps');
const moved = Tray.moveApp(ids(saved), 'C.desktop', 1);
check(moved.join() === 'B.desktop,C.desktop,A.desktop', 'Move right');
check(Tray.moveApp(moved, 'C.desktop', -1).join() === ids(saved).join(), 'Move left');
check(Tray.moveApp(moved, 'A.desktop', 1).join() === moved.join(), 'Do not wrap');
check(Tray.moveApp(moved, 'missing.desktop', 1).join() === moved.join(), 'Ignore removed app');
history.add({names: ['C']});
history.add({names: ['D']});
check(ids(moved).join() === 'D.desktop,B.desktop,C.desktop,A.desktop', 'Reopen preserves manual order');

// Only use tray slots even when other panel items are interleaved.
for (const reverse of [false, true]) {
    const panel = ['menu', 'A', 'system', 'C', 'B', 'clock'];
    const ranks = new Map([['C', 0], ['B', 1], ['A', 2]]);
    let changes = 0;
    const box = {
        get_children: () => panel.slice(),
        set_child_at_index(child, slot) {
            panel.splice(panel.indexOf(child), 1);
            panel.splice(slot, 0, child);
            changes++;
        },
    };
    Tray.sortTraySlots(box, ranks, reverse);
    check(panel.join() === (reverse ? 'menu,A,system,B,C,clock' : 'menu,C,system,B,A,clock'),
        'Leave non-tray icons where they were');
    changes = 0;
    Tray.sortTraySlots(box, ranks, reverse);
    check(!changes, 'Do not move already sorted icons');
}
print('Tray order tests passed');
