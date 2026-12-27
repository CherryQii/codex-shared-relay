'use strict';
// Resolve UI strings only. Never translate titles, paths or conversation content.
let chinese=true;
function setLanguage(lang) { chinese=/^zh(?:-|$)/i.test(lang); }
function tr(zh,en) { return chinese?zh:en; }
module.exports={setLanguage,tr};
