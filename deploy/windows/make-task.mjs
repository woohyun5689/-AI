import { fileURLToPath } from 'node:url';
import { writeFile, access } from 'node:fs/promises';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const index = process.argv.indexOf('--user');
const account = index >= 0 ? process.argv[index + 1] : undefined;
if (
  !account ||
  !/^[\w .@\\-]{1,160}$/.test(account) ||
  /^(SYSTEM|LOCAL SERVICE|NETWORK SERVICE|S-1-5-(18|19|20))$/i.test(account)
) {
  console.error('Usage: node deploy/windows/make-task.mjs --user "SERVER\\codecheck"');
  process.exit(1);
}
await access('.env');
await access('node_modules/playwright');
const xml = (value) =>
  value.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
  );
const text = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>CodeCheck for server.lionwolfgang.cloud</Description></RegistrationInfo>
  <Triggers><BootTrigger><Enabled>true</Enabled><Delay>PT30S</Delay></BootTrigger></Triggers>
  <Principals><Principal id="Account"><UserId>${xml(account)}</UserId><LogonType>Password</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><Enabled>true</Enabled><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>10</Count></RestartOnFailure></Settings>
  <Actions Context="Account"><Exec><Command>${xml(process.execPath)}</Command><Arguments>"${xml(path.join(root, 'deploy/windows/start.mjs'))}"</Arguments><WorkingDirectory>${xml(root)}</WorkingDirectory></Exec></Actions>
</Task>`;
await writeFile('CodeCheck-task.xml', '\uFEFF' + text, { encoding: 'utf16le' });
console.log(
  'Generated CodeCheck-task.xml only. Import it in Windows Task Scheduler on this server and supply the account password there. No task has been registered.',
);
