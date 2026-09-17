// Parse training text only. Never evaluate, import or execute dataset code.
import { parse } from 'acorn';
import { load } from 'cheerio';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const results = JSON.parse(input).map(({ code, language }) => {
  try {
    if (language === 'html') {
      if (!/<html[\s>]/i.test(code) || !/<\/html>\s*$/i.test(code)) throw new Error('Incomplete HTML document');
      const $ = load(code);
      if ($('script[src]').length || $('link[rel="stylesheet"][href]').length) throw new Error('External assets required');
      for (const script of $('script').toArray()) {
        const type = $(script).attr('type');
        if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) continue;
        parse($(script).html() ?? '', { ecmaVersion: 'latest', sourceType: type === 'module' ? 'module' : 'script' });
      }
    } else parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
    return { valid: true };
  } catch (error) { return { valid: false, reason: error.message }; }
});
process.stdout.write(JSON.stringify(results));
