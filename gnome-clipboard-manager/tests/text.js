import {classify} from '../text.js';
function check(condition) {
    if (!condition) throw Error('Format classification failed');
}
check(classify(['SAVE_TARGETS', 'TARGETS', 'UTF8_STRING', 'text/plain;charset=UTF-8']).bridge);
check(!classify(['text/plain', 'text/plain;charset=utf-8']).bridge);
check(!classify(['text/plain', 'text/html']).bridge);
check(!classify(['text/plain', 'x-kde-passwordManagerHint']));
check(!classify(['text/plain', 'text/uri-list']));
check(!classify(['image/png']));
