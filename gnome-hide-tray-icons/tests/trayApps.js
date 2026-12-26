// Run with gjs -m tests/trayApps.js.
import {TrayHistory} from '../trayApps.js';

function resolveTrayApps(known, installed) {
    return new TrayHistory(known, installed).apps;
}

function desktop(name, id, wmClass = null, visible = true) {
    return {
        get_id: () => id,
        get_name: () => name,
        get_startup_wm_class: () => wmClass,
        should_show: () => visible,
    };
}

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

const installed = [
    desktop('Motrix', 'motrix.desktop', 'Motrix'),
    desktop('ElyMail Helper', 'elymail-helper.desktop'),
    desktop('Background', 'background.desktop', null, false),
    desktop('test.py', 'test.desktop'),
];
const known = [
    {label: 'flow.py', names: ['flow.py', 'jitword-local', ':1.123']},
    {label: 'desktop.py', names: ['desktop.py', 'jitword-local']},
    {label: 'test.py', names: ['test.py']},
    {label: 'ElyMail', names: ['ElyMail']},
    {label: 'Background', names: ['Background']},
    {label: 'Motrix', names: ['Motrix', 'Motrix_status_icon_1', ':1.251']},
    {label: 'motrix', names: ['motrix', 'second-id']},
    null,
];

const apps = resolveTrayApps(known, installed);
check(apps.length === 1 && apps[0].desktop.get_name() === 'Motrix',
    'Only installed, visible tray apps should be listed, once each');
check(apps[0].label === 'Motrix' && apps[0].matchNames.includes('second-id'),
    'Keep tray names for both exact and substring rules');
check(!apps[0].matchNames.includes(':1.251'), 'Ignore transient D-Bus addresses');
check(!resolveTrayApps(known, []).length, 'Uninstall must hide previously seen apps');
check(!resolveTrayApps({}, installed).length, 'Ignore invalid history');

const [app] = resolveTrayApps(known, [desktop('JitWord', 'jitword-local.desktop')]);
check(app.desktop.get_name() === 'JitWord' && app.label === 'jitword-local',
    'Use the installed app name and stable tray ID instead of a script filename');
const [wmApp] = resolveTrayApps(known, [desktop('Downloader', 'download.desktop', 'motrix')]);
check(wmApp.label === 'Motrix', 'Allow exact StartupWMClass matches');

const settings = {
    value: JSON.stringify(known),
    writes: 0,
    get_string(key) {
        check(key === 'known-apps', 'Only read tray history');
        return this.value;
    },
    set_string(key, value) {
        check(key === 'known-apps', 'Never edit hidden rules');
        this.value = value;
        this.writes++;
    },
};
const history = TrayHistory.fromSettings(settings, installed);
history.save(settings);
const clean = JSON.parse(settings.value);
check(clean.length === 1 && clean[0].id === 'motrix.desktop',
    'Replace old roles with a unique desktop ID');
history.add({names: ['missing-app', 'flow.py']});
history.add({names: ['Motrix', 'test.PY', 'script.sh', ':1.9', 'org.kde.StatusNotifierItem-1-2']});
history.save(settings);
check(settings.writes === 1, 'Scripts and repeat launches must cause no writes');
TrayHistory.fromSettings(settings, installed).save(settings);
check(settings.writes === 1, 'Migration must be idempotent');
TrayHistory.fromSettings(settings, [desktop('Other', 'second-id.desktop')]).save(settings);
check(settings.value === '[]', 'Uninstall must remove the record even if aliases match');

const jit = new TrayHistory(known, [desktop('JitWord', 'jitword-local.desktop')]);
jit.save(settings);
check(!settings.value.includes('.py') && JSON.parse(settings.value).length === 1,
    'Do not store script aliases even for installed apps');
print('Tray app tests passed');
