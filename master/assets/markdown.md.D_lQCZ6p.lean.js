import{C as h,o as p,c as k,j as s,a as e,E as t,w as n,ah as o}from"./chunks/framework.BvHrXSZt.js";const m=JSON.parse('{"title":"Markdown","description":"","frontmatter":{},"headers":[],"relativePath":"markdown.md","filePath":"markdown.md"}'),u={name:"markdown.md"},f=Object.assign(u,{setup(g){const l={run:"build",program:{files:[{name:"playground.ts",setup:{before:[],after:[]},code:`import { Console, Markdown } from "rich-ts";

const console = new Console();

const md = new Markdown(\`# Hello, World!

This is **bold**, this is *italic*, and this is \\\`inline code\\\`.

> A quote is set off by a bar in the margin.

## A List

- Item one
- Item two
  - Nested item
- Item three

## Code

\\\`\\\`\\\`typescript
const greeting = (name: string) => \\\`Hello, \\\${name}!\\\`;
console.log(greeting("World"));
\\\`\\\`\\\`

---\`);

console.print(md);`}],terminal:{columns:75,rows:24},contrast:"readable"},options:{sliders:!1},label:"Output",caption:"produced by running the code above",tryIt:{playground:"playground",program:"program.eJxNUsGK2zAQ_ZXZSQ-OsXMoLQWHLCx7aaHtqdDDasGyNXZEpZErTQjB-N-Lkni3oMNo5r03mqeZcbCOEjYvM7L2hA1OTl_GGE5sdpKwwkRymrCZsaMhRMLm5bVCPQjFHC4V9sFknvVTiAIzPAdOwVEFP3T8Y8KZYYEhBg8Ko-2PtSSFe8WK-8BJoL_B4QBM55VcbP9DeHMvroJFu4Gv5Fyo4HeIzjxk7K-jTWATlGUXnCnLCmTNWNHO9mUFms1bVqnWsrNMkAdQqt1llUd4gr-nIJQhiQTCMEB3AQ2djmAZ5EjgdRwtX_GbDTzBd5skX2r4JuQhML3Fcg6KAWr4SUnIgBXy78VjJLqrPOdHsGKl2tuRy0Spj3aS1YcxEonlEQ5Q5M9qIEm0PG7h8JjHuVui1Ic5l5cHpdr9jRwc7VwYi1WiUHh1TuH26vTa9DpFXbfv9mfmFC1L4c12j8trhULRW9YuL0Uf3MlzwubL5wpjOCdsPn66LgVL1EmwwUja6M4RLv8A6xHVJA"},output:{light:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#fafafa;color:#383a42;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">
<span style="color:#383a42">                               </span><span style="color:#383a42;font-weight:bold;text-decoration-line:underline">Hello, World!</span><span style="color:#383a42">                               </span>

<span style="color:#383a42">This is </span><span style="color:#383a42;font-weight:bold">bold</span><span style="color:#383a42">, this is </span><span style="color:#383a42;font-style:italic">italic</span><span style="color:#383a42">, and this is </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">inline code</span><span style="color:#383a42">.                     </span>

<span style="color:#a626a4">▌ A quote is set off by a bar in the margin.                             </span>

<span style="color:#a626a4;text-decoration-line:underline">A List</span><span style="color:#383a42">                                                                     </span>

<span style="color:#383a42;font-weight:bold"> • </span><span style="color:#383a42">Item one                                                                </span>
<span style="color:#383a42;font-weight:bold"> • </span><span style="color:#383a42">Item two                                                                </span>
<span style="color:#383a42;font-weight:bold">    • </span><span style="color:#383a42">Nested item                                                          </span>
<span style="color:#383a42;font-weight:bold"> • </span><span style="color:#383a42">Item three                                                              </span>

<span style="color:#a626a4;text-decoration-line:underline">Code</span><span style="color:#383a42">                                                                       </span>

<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">                                                                           </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold"> const greeting = (name: string) =&gt; \`Hello, \${name}!\`;                     </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold"> console.log(greeting("World"));                                           </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">                                                                           </span>

<span style="color:#86878c">---------------------------------------------------------------------------</span>

</pre>`,dark:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#282c34;color:#abb2bf;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">
<span style="color:#abb2bf">                               </span><span style="color:#abb2bf;font-weight:bold;text-decoration-line:underline">Hello, World!</span><span style="color:#abb2bf">                               </span>

<span style="color:#abb2bf">This is </span><span style="color:#abb2bf;font-weight:bold">bold</span><span style="color:#abb2bf">, this is </span><span style="color:#abb2bf;font-style:italic">italic</span><span style="color:#abb2bf">, and this is </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">inline code</span><span style="color:#abb2bf">.                     </span>

<span style="color:#c678dd">▌ A quote is set off by a bar in the margin.                             </span>

<span style="color:#c678dd;text-decoration-line:underline">A List</span><span style="color:#abb2bf">                                                                     </span>

<span style="color:#abb2bf;font-weight:bold"> • </span><span style="color:#abb2bf">Item one                                                                </span>
<span style="color:#abb2bf;font-weight:bold"> • </span><span style="color:#abb2bf">Item two                                                                </span>
<span style="color:#abb2bf;font-weight:bold">    • </span><span style="color:#abb2bf">Nested item                                                          </span>
<span style="color:#abb2bf;font-weight:bold"> • </span><span style="color:#abb2bf">Item three                                                              </span>

<span style="color:#c678dd;text-decoration-line:underline">Code</span><span style="color:#abb2bf">                                                                       </span>

<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">                                                                           </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold"> const greeting = (name: string) =&gt; \`Hello, \${name}!\`;                     </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold"> console.log(greeting("World"));                                           </span>
<span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">                                                                           </span>

<span style="color:#777c87">---------------------------------------------------------------------------</span>

</pre>`,columns:75}},r={run:"build",program:{files:[{name:"playground.ts",setup:{before:[],after:[]},code:`import { Console, Markdown } from "rich-ts";

const console = new Console({ width: 48 });

console.print(new Markdown(\`| Subpath | Installs | Size |
|:--------|:--------:|-----:|
| \\\`./widgets\\\` | **mobx** | 41 kB |
| \\\`./host\\\` | nothing | 9 kB |\`));`}],terminal:{columns:75,rows:24},contrast:"readable"},options:{sliders:!1},label:"Output",caption:"produced by running the code above",tryIt:{playground:"playground",program:"program.eJxF0E1PwzAMBuC_Yvm0Vd0QaAjIxAVOHDjtuExq2mZrtNSuElcFmv53tC_wxT48ryy9I-6dtxHVdkQyrUWFnTffh8A91UuJmGO00neoRiztnoNFtd3laPZiw-mccqy4PuVc23EQGOGdKbK3OXyacKx5IJhgH7gFjcFVzUKixrUmTRVTFKguHF6B7HALz0YYXC2NgtUzTPM_zt4uu-BIZid8ezArEmz6sjPSQIIPimK8j5Bg434sJE1JLa7zf6l0XZoSaF0s7wZXH6xErQtIkGUtl19ZBglW93B8g3_XcJQLIpbG0QESvJxJMZ-vcdrlKDa0jow_9Vax71uKqJ4ecww8RFQPq3NvJMFEQYXBmtqU3uL0C4CUhWc"},output:{light:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#fafafa;color:#383a42;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">

<span style="color:#0997b3">                            </span>
<span style="color:#0997b3"> Subpath</span><span style="color:#383a42;font-weight:bold">   </span><span style="color:#0997b3"> Installs</span><span style="color:#383a42;font-weight:bold"> </span><span style="color:#0997b3"> </span><span style="color:#383a42;font-weight:bold"> </span><span style="color:#0997b3">Size </span>
<span style="color:#0997b3"> ────────────────────────── </span>
<span style="color:#0997b3"> </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">./widgets</span><span style="color:#383a42"> </span><span style="color:#0997b3"> </span><span style="color:#383a42">  </span><span style="color:#383a42;font-weight:bold">mobx</span><span style="color:#383a42">   </span><span style="color:#0997b3"> </span><span style="color:#383a42">41 kB</span><span style="color:#0997b3"> </span>
<span style="color:#0997b3"> </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">./host</span><span style="color:#383a42">    </span><span style="color:#0997b3"> </span><span style="color:#383a42">nothing  </span><span style="color:#0997b3"> </span><span style="color:#383a42"> 9 kB</span><span style="color:#0997b3"> </span>
<span style="color:#0997b3">                            </span>
</pre>`,dark:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#282c34;color:#abb2bf;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">

<span style="color:#56b6c2">                            </span>
<span style="color:#56b6c2"> Subpath</span><span style="color:#abb2bf;font-weight:bold">   </span><span style="color:#56b6c2"> Installs</span><span style="color:#abb2bf;font-weight:bold"> </span><span style="color:#56b6c2"> </span><span style="color:#abb2bf;font-weight:bold"> </span><span style="color:#56b6c2">Size </span>
<span style="color:#56b6c2"> ────────────────────────── </span>
<span style="color:#56b6c2"> </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">./widgets</span><span style="color:#abb2bf"> </span><span style="color:#56b6c2"> </span><span style="color:#abb2bf">  </span><span style="color:#abb2bf;font-weight:bold">mobx</span><span style="color:#abb2bf">   </span><span style="color:#56b6c2"> </span><span style="color:#abb2bf">41 kB</span><span style="color:#56b6c2"> </span>
<span style="color:#56b6c2"> </span><span style="color:#00d7d7;background-color:#1c1c1c;font-weight:bold">./host</span><span style="color:#abb2bf">    </span><span style="color:#56b6c2"> </span><span style="color:#abb2bf">nothing  </span><span style="color:#56b6c2"> </span><span style="color:#abb2bf"> 9 kB</span><span style="color:#56b6c2"> </span>
<span style="color:#56b6c2">                            </span>
</pre>`,columns:28}},c={run:"build",program:{files:[{name:"playground.ts",setup:{before:[],after:[]},code:`import { Console, Markdown } from "rich-ts";

const console = new Console({ width: 40 });

console.print(new Markdown("Read [the guide](https://example.com), then run \`npm test\`.", {
  hyperlinks: false,
  inlineCodeStyle: "bold magenta",
}));`}],terminal:{columns:75,rows:24},contrast:"readable"},options:{sliders:!1},label:"Output",caption:"produced by running the code above",tryIt:{playground:"playground",program:"program.eJw9kMFqwzAQRH9l2ZMNalJKSkGhp5x7aY9RIIq1jkWklZDWuMH434tb0tswvMfAzNj7QBX1cUa2kVBjDvZ-LWlkt5GKCivJmFHPeKE-FUJ9PCm0vVBZ46KwS271fMypCMxwSFxTIAUfttxcmhgW6EuKYLD4bniSanBv2HCXuAp0fzi8A9P0kJsZJu9k0LB7hqX9x1OgTS6epVnhx0Bj8JOsg6MMBNfROzo1g0iuerulbxtzoE2XYqtABmIoI8OZcwShKueNQQWzYYDhnqkEz7eqobehklpbz8EzHZKjL7kH0mDwkoKDaK_EYg0qw0vb7nE5KRQq0bMN619dCmPkivrtVWFJU0X9svv9i6XYKqixkHX2EgiXH6-nh5Q"},output:{light:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#fafafa;color:#383a42;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">
<span style="color:#383a42">Read </span><span style="color:#61afef">the guide</span><span style="color:#383a42"> (</span><span style="color:#0184bc;text-decoration-line:underline">https://example.com</span><span style="color:#383a42">),   </span>
<span style="color:#383a42">then run </span><span style="color:#a626a4;font-weight:bold">npm test</span><span style="color:#383a42">.                      </span>
</pre>`,dark:`<pre style="all:initial;direction:ltr;unicode-bidi:isolate;display:block;background:#282c34;color:#abb2bf;padding:1em;font:var(--rich-fragment-font,medium/1.2 monospace);white-space:pre;overflow-x:auto">
<span style="color:#abb2bf">Read </span><span style="color:#61afef">the guide</span><span style="color:#abb2bf"> (</span><span style="color:#61afef;text-decoration-line:underline">https://example.com</span><span style="color:#abb2bf">),   </span>
<span style="color:#abb2bf">then run </span><span style="color:#c678dd;font-weight:bold">npm test</span><span style="color:#abb2bf">.                      </span>
</pre>`,columns:40}},d={run:"never",label:"Not run",note:"It needs a real Node process (a file, stdin, or process exit). Run it locally to see it."};return(y,i)=>{const a=h("RichExample");return p(),k("div",null,[i[4]||(i[4]=s("h1",{id:"markdown",tabindex:"-1"},[e("Markdown "),s("a",{class:"header-anchor",href:"#markdown","aria-label":'Permalink to "Markdown"'},"​")],-1)),i[5]||(i[5]=s("p",null,[s("code",null,"Markdown"),e(" renders Markdown-formatted text in the terminal with styled headings, lists, emphasis, quotes, tables, rules and code blocks.")],-1)),i[6]||(i[6]=s("h2",{id:"basic-usage",tabindex:"-1"},[e("Basic usage "),s("a",{class:"header-anchor",href:"#basic-usage","aria-label":'Permalink to "Basic usage"'},"​")],-1)),t(a,{card:l},{default:n(()=>[...i[0]||(i[0]=[s("div",{class:"language-typescript vp-adaptive-theme"},[s("button",{title:"Copy Code",class:"copy"}),s("span",{class:"lang"},"typescript"),s("pre",{class:"shiki shiki-themes one-light one-dark-pro vp-code",tabindex:"0"},[s("code",null,[s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"import"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," { "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," } "),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"from"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "rich-ts"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},";")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," console"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"();")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," md"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"`# Hello, World!")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"This is **bold**, this is *italic*, and this is "),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"inline code"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},".")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"> A quote is set off by a bar in the margin.")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"## A List")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"- Item one")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"- Item two")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"  - Nested item")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"- Item three")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"## Code")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`\\`\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"typescript")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"const greeting = (name: string) => "),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"Hello, "),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\$"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"{name}!"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},";")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},'console.log(greeting("World"));')]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`\\`\\`")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"---`"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},");")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E5C07B"}},"console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"."),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}},"print"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E06C75"}},"md"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},");")])])])],-1)])]),_:1}),i[7]||(i[7]=o("",8)),t(a,{card:r},{default:n(()=>[...i[1]||(i[1]=[s("div",{class:"language-typescript vp-adaptive-theme"},[s("button",{title:"Copy Code",class:"copy"}),s("span",{class:"lang"},"typescript"),s("pre",{class:"shiki shiki-themes one-light one-dark-pro vp-code",tabindex:"0"},[s("code",null,[s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"import"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," { "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," } "),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"from"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "rich-ts"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},";")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," console"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"({ "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"width"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#ABB2BF"}},":"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#D19A66"}}," 48"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," });")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E5C07B"}},"console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"."),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}},"print"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"`| Subpath | Installs | Size |")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"|:--------|:--------:|-----:|")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"| "),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"./widgets"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}}," | **mobx** | 41 kB |")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"| "),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},"./host"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}},"\\`"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}}," | nothing | 9 kB |`"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"));")])])])],-1)])]),_:1}),i[8]||(i[8]=o("",4)),t(a,{card:c},{default:n(()=>[...i[2]||(i[2]=[s("div",{class:"language-typescript vp-adaptive-theme"},[s("button",{title:"Copy Code",class:"copy"}),s("span",{class:"lang"},"typescript"),s("pre",{class:"shiki shiki-themes one-light one-dark-pro vp-code",tabindex:"0"},[s("code",null,[s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"import"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," { "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," } "),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"from"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "rich-ts"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},";")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," console"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"({ "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"width"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#ABB2BF"}},":"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#D19A66"}}," 40"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," });")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E5C07B"}},"console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"."),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}},"print"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},'"Read [the guide](https://example.com), then run `npm test`."'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", {")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"  hyperlinks"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#ABB2BF"}},":"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#D19A66"}}," false"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},",")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"  inlineCodeStyle"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#ABB2BF"}},":"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "bold magenta"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},",")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"}));")])])])],-1)])]),_:1}),i[9]||(i[9]=s("h2",{id:"rendering-a-markdown-file",tabindex:"-1"},[e("Rendering a Markdown file "),s("a",{class:"header-anchor",href:"#rendering-a-markdown-file","aria-label":'Permalink to "Rendering a Markdown file"'},"​")],-1)),i[10]||(i[10]=s("p",null,"The most common real-world pattern — read a Markdown file from disk and render it:",-1)),t(a,{card:d},{default:n(()=>[...i[3]||(i[3]=[s("div",{class:"language-typescript vp-adaptive-theme"},[s("button",{title:"Copy Code",class:"copy"}),s("span",{class:"lang"},"typescript"),s("pre",{class:"shiki shiki-themes one-light one-dark-pro vp-code",tabindex:"0"},[s("code",null,[s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"import"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," { "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," } "),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"from"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "rich-ts"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},";")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"import"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," { "),s("span",{style:{"--shiki-light":"#E45649","--shiki-dark":"#E06C75"}},"readFileSync"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}}," } "),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"from"),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},' "fs"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},";")]),e(`
`),s("span",{class:"line"}),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," console"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"();")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}},"const"),s("span",{style:{"--shiki-light":"#986801","--shiki-dark":"#E5C07B"}}," md"),s("span",{style:{"--shiki-light":"#0184BC","--shiki-dark":"#56B6C2"}}," ="),s("span",{style:{"--shiki-light":"#A626A4","--shiki-dark":"#C678DD"}}," new"),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}}," Markdown"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}},"readFileSync"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},'"README.md"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},", "),s("span",{style:{"--shiki-light":"#50A14F","--shiki-dark":"#98C379"}},'"utf-8"'),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"));")]),e(`
`),s("span",{class:"line"},[s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E5C07B"}},"console"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"."),s("span",{style:{"--shiki-light":"#4078F2","--shiki-dark":"#61AFEF"}},"print"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},"("),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#E06C75"}},"md"),s("span",{style:{"--shiki-light":"#383A42","--shiki-dark":"#ABB2BF"}},");")])])])],-1)])]),_:1})])}}});export{m as __pageData,f as default};
