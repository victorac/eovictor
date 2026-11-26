// Everything personal about the site in one place: change it here and the
// toolbar, the About card and the page title all follow.

export const site = {
  name: "Victor de Abreu Campos",
  role: "Software Engineer · MSc in Computer Science",
  interests: "Data, machine learning, and game development.",
  place: "Based in São Paulo.",
  email: "hello@eovictor.com",

  /** the greeting in the toolbar rolls through these, one after another */
  greetings: ["Oi, é o victor", "Hi, this is Victor", "もしもし、ビクターです"],

  /** shown in the toolbar (with the icon, a file in public/) and on the About card */
  links: [
    { label: "LinkedIn", href: "https://linkedin.com/in/victordeac", icon: "/InBug-White.png" },
    { label: "GitHub", href: "https://github.com/victorac", icon: "/GitHub_Invertocat_White_Clearspace.svg" },
  ],

  /**
   * Published-to-web CSV link of the Google Sheet that holds the feed
   * (Sheets: File > Share > Publish to web > pick the sheet tab > CSV > Publish).
   * Leave empty to use only the fallback entries in content/feed.ts. The column
   * layout is in feed-sheet-template.csv.
   */
  feedSheet:
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vSjTm515cZeiu8blSKPxI7ICsul5cTiyZhC665nN-WeQnjclhOxiLf399YruL_vgnnzBUcC9S3is-3E/pub?gid=1797861150&single=true&output=csv",
};
