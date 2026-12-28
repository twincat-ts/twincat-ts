import { withMermaid } from "vitepress-plugin-mermaid";

export default withMermaid({
  title: "twincat-ts",
  description: "Build TwinCAT HMIs in TypeScript, with the PLC's own symbols as typed, live objects.",
  // GitHub Pages serves the site in a folder named after the repository.
  base: "/twincat-ts/",
  cleanUrls: true,
  // Mermaid's own dependencies are CommonJS, which the dev server serves only when it bundles them with it.
  vite: { optimizeDeps: { include: ["mermaid"] } },
  themeConfig: {
    search: { provider: "local" },
    outline: "deep",
    socialLinks: [{ icon: "github", link: "https://github.com/twincat-ts/twincat-ts" }],
    sidebar: [
      { text: "Getting started", link: "/getting-started" },
      { text: "Run the example", link: "/example" },
      {
        text: "Guides",
        items: [
          { text: "How the pieces fit", link: "/guide/how-it-fits" },
          { text: "Generating types", link: "/guide/generating-types" },
          { text: "Running the gateway", link: "/guide/gateway" },
          { text: "Reading and writing in React", link: "/guide/react" },
          { text: "Ready-made fields", link: "/guide/react-ui" },
          { text: "When the PLC changes", link: "/guide/plc-changes" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "PLC types in TypeScript", link: "/reference/types" },
          { text: "Wire protocol", link: "/reference/protocol" },
        ],
      },
    ],
    footer: {
      message:
        "twincat-ts is an independent community project. It is not affiliated with, endorsed by, or supported by Beckhoff Automation. TwinCAT® is a registered trademark of Beckhoff Automation GmbH.",
    },
  },
});
