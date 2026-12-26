// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const home = GLib.get_home_dir();
const flags = Gio.SubprocessFlags;

// Only an explicit "f " command splits off a directory. Preserve spaces in
// ordinary file searches, and backslashes in regexes. Never use a shell.
function parseCommand(query) {
  const match = /^(?:"([^"]+)"|'([^']+)'|([^\s"'][^\s]*))(?:\s+(.+))?$/u.exec(query);
  if (!match) return null;
  let dir = match[4] ?? '~';
  if (/^["']/u.test(dir)) {
    if (dir.length < 3 || dir.at(-1) !== dir[0]) return null;
    dir = dir.slice(1, -1);
  }
  if (dir === '~' || dir.startsWith('~/')) dir = home + dir.slice(1);
  return {
    pattern: match[1] ?? match[2] ?? match[3],
    root: GLib.canonicalize_filename(dir, home),
  };
}

function run(argv, cancel) {
  const child = Gio.Subprocess.new(argv, flags.STDOUT_PIPE | flags.STDERR_SILENCE);
  const id = cancel.connect(() => child.force_exit());
  return new Promise((resolve, reject) => {
    child.communicate_async(null, cancel, (proc, result) => {
      if (id) cancel.disconnect(id);
      try {
        const [, output] = proc.communicate_finish(result);
        if (!proc.get_successful()) throw new Error('fd search failed');
        resolve(output);
      } catch (error) {
        reject(error);
      }
    });
  });
}

export class FileSearch {
  constructor() {
    this.id = 'search-light-files';
    this.bin = GLib.find_program_in_path('fd') ?? GLib.find_program_in_path('fdfind');
  }

  async getInitialResultSet(query, request, command) {
    if (!this.bin) return [];
    const params = command ? parseCommand(query) : { pattern: query, root: home };
    if (!params) throw new Error('Incomplete file query');
    let { pattern, root } = params;
    const argv = [
      this.bin, '--absolute-path', '--type', 'f', '--color', 'never', '--print0',
      '--max-results', '12', '--threads', '2',
    ];
    // Accept common shell wildcards as well as native fd regular expressions.
    if (pattern.startsWith('re:')) pattern = pattern.slice(3);
    else if (pattern.startsWith('glob:')) {
      pattern = pattern.slice(5);
      argv.push('--glob');
    } else if (/[?*]/u.test(pattern) && !/[\^$\\()]|\.\*/u.test(pattern)) {
      argv.push('--glob');
    }
    if (!pattern) return [];
    const output = await run([...argv, '--', pattern, root], request);
    if (request.is_cancelled()) return [];
    // Preserve spaces and embedded newlines in paths.
    const data = output.get_data();
    if (!data) return [];
    const results = [];
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let start = 0;
    while (results.length < 12) {
      const end = data.indexOf(0, start);
      if (end === -1) break;
      try {
        results.push(decoder.decode(data.subarray(start, end)));
      } catch { /* Ignore paths not representable as UTF-8. */ }
      start = end + 1;
    }
    return results;
  }

  getResultMetas(paths) {
    return paths.map(id => {
      const name = GLib.path_get_basename(id);
      const parent = GLib.path_get_dirname(id);
      const [type] = Gio.content_type_guess(name, null);
      return {
        id, name, description: parent === home ? '~' :
          parent.startsWith(home + '/') ? '~' + parent.slice(home.length) : parent,
        createIcon: size => new St.Icon({
          gicon: Gio.content_type_get_icon(type), icon_size: size,
        }),
      };
    });
  }

  activateResult(id) {
    const uri = Gio.File.new_for_path(id).get_uri();
    const context = global.create_app_launch_context(global.get_current_time(), -1);
    Gio.AppInfo.launch_default_for_uri_async(uri, context, null, (_, result) => {
      try {
        Gio.AppInfo.launch_default_for_uri_finish(result);
      } catch (error) {
        Main.notifyError(_('Unable to open file'), error.message);
      }
    });
  }
}
