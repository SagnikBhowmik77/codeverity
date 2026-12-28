// Makes codeverity.vsix, the file VS Code installs: a ZIP with the extension and two lists.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { zipSync, strToU8 } = createRequire(new URL('../../client/package.json', import.meta.url))('fflate');
const read = (name) => readFileSync(new URL(name, import.meta.url));
const about = JSON.parse(read('package.json'));
const types = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="js" ContentType="application/javascript"/><Default Extension="md" ContentType="text/markdown"/><Default Extension="vsixmanifest" ContentType="text/xml"/></Types>';
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${about.name}" Version="${about.version}" Publisher="${about.publisher}"/>
    <DisplayName>${about.displayName}</DisplayName>
    <Description xml:space="preserve">${about.description}</Description>
    <Categories>${about.categories.join(',')}</Categories>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${about.engines.vscode}"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
  </Assets>
</PackageManifest>`;
const zip = zipSync({ '[Content_Types].xml': strToU8(types), 'extension.vsixmanifest': strToU8(manifest), ...Object.fromEntries(['package.json', 'extension.js', 'README.md'].map((n) => [`extension/${n}`, new Uint8Array(read(n))])) });
writeFileSync(new URL('codeverity.vsix', import.meta.url), zip);
console.log(`codeverity.vsix, ${zip.length} bytes`);
