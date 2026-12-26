import Clutter from "gi://Clutter";
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
const wait = ms => new Promise(resolve => GLib.timeout_add(0, ms, () => {resolve();return 0;}));
function check(v,msg){if (!v)throw Error(msg);}
export default class Check extends Extension {
    enable(){this.run().catch(e=>logError(e,'CLIPTEST fail')).finally(()=>global.context.terminate());}
    disable(){}
    async run(){
        await wait(1100);
        Main.overview.hide();
        this.keyboard = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this.keyboard.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Shift_L,Clutter.KeyState.PRESSED);
        this.keyboard.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Shift_L,Clutter.KeyState.RELEASED);
        await wait(500);
        const ext=Main.extensionManager.lookup('clipboard-manager@tanzhenyu');
        check(ext?.state===1,'enable '+ext?.error);
        const c=ext.stateObj;
        const type=Meta.SelectionType.SELECTION_CLIPBOARD;
        const set=(mime,text)=>c.selection.set_owner(type,Meta.SelectionSourceMemory.new(mime,
            new GLib.Bytes(new TextEncoder().encode(text))));
        set('text/plain;charset=utf-8','hello 世界');
        await wait(1700);
        console.log('CLIPTEST formats',c.selection.get_mimetypes(type),c.history.length);
        check(c.history[0]==='hello 世界','history');
        check(c.selection.get_mimetypes(type).includes('text/plain'),'bridge');
        const app = Gio.Subprocess.new(['/usr/bin/python3', GLib.get_home_dir()+'/entry.py'], Gio.SubprocessFlags.NONE);
        await wait(1100);
        check(global.display.focus_window?.title==='Clipboard test','input window');
        c.button.menu.open();
        await wait(350);
        const children = Main.panel._rightBox.get_children();
        check(children.indexOf(c.button.container) + 1 === children.indexOf(Main.panel.statusArea.keyboard.container),
            'keyboard order');
        function findPaste(actor) {
            if (actor.get_child?.()?.text === '纯文本粘贴') return actor;
            for (const child of actor.get_children()) {
                const result = findPaste(child);
                if (result) return result;
            }
            return null;
        }
        const paste = findPaste(c.button.menu.actor);
        console.log('CLIPTEST paste', !!paste, paste?.mapped);
        check(paste?.mapped, 'history not visible');
        paste.emit('clicked',1);
        await wait(950);
        check(global.display.focus_window?.title==='Pasted','plain paste');
        app.force_exit();
        set('image/png','test');
        await wait(100);
        check(c.history.length===1,'image');
        c.settings.set_boolean('bridge',false);
        for(let i=0;i<12;i++){set('text/plain','test'+i);await wait(45);}
        check(c.history.length===10,'limit');
        c.button.menu.open();
        await wait(300);
        c.button.menu.close();
        c.settings.set_int('history-size',3);
        await wait(300);
        check(c.history.length===3,'resize');
        c.settings.set_boolean('record',false);
        await wait(100);
        check(!c.history.length,'pause');
        console.log('CLIPTEST PASS');
    }
}
