# Bundled components

The repository's MIT license covers the original relay and companion code. The following dependencies retain their own notices inside the distributed files.

| Component | Source | License in the archive |
| --- | --- | --- |
| websockets 16.0 for Python 3.10 | [PyPI wheel](https://pypi.org/project/websockets/16.0/#files) | BSD-3-Clause, `websockets-16.0.dist-info/licenses/LICENSE` |
| websockets 17.2 for Python 3.11+ | [PyPI wheel](https://pypi.org/project/websockets/17.2/#files) | BSD-3-Clause, `websockets-17.2.dist-info/licenses/LICENSE` |
| ws 8.23.1 | [npm](https://www.npmjs.com/package/ws/v/8.23.1) | MIT, `extension/node_modules/ws/LICENSE` |
| markdown-it 15.2.2 | [npm](https://www.npmjs.com/package/markdown-it/v/15.2.2) | MIT, `extension/vendor/markdown-it-LICENSE.txt` |
| KaTeX 0.16.47 and its bundled fonts | [npm](https://www.npmjs.com/package/katex/v/0.16.47) | MIT package, `extension/vendor/katex-LICENSE.txt` |
| @vscode/markdown-it-katex 1.1.2 | [npm](https://www.npmjs.com/package/@vscode/markdown-it-katex/v/1.1.2) | MIT and included notices, `extension/vendor/markdown-it-katex-LICENSE.txt` |

The Python wheels and the VSIX are ZIP archives. Use `unzip -l` to inspect contents. `projects/prepare_reader.py` checks npm tarballs against pinned SHA-512 values before extracting selected files. It embeds KaTeX WOFF2 fonts in the style sheet. `relay_common.py` checks the selected wheel against a pinned SHA-256 value. `SHA256SUMS` covers the shipped binaries for corruption detection. Compare your archive with a trusted source before running it.

No Codex executable, official Codex extension, VS Code Server, user profile or test session is redistributed.
