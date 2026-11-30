import Block from "./components/Block.astro";
import Break from "./components/Break.astro";
import Code from "./components/Code.astro";
import Columns from "./components/Columns.astro";
import Iframe from "./components/Iframe.astro";
import Button from "./components/Button.astro";
import Buttons from "./components/Buttons.astro";
import Cover from "./components/Cover.astro";
import File from "./components/File.astro";
import Pullquote from "./components/Pullquote.astro";
import { emdashMarkComponents } from "./components/marks.ts";

import Embed from "./components/Embed.astro";
import HtmlBlock from "./components/HtmlBlock.astro";
import Table from "./components/Table.astro";
import PTImage from "../PTImage.astro";
import Gallery from "../Gallery.astro";
import Video from "../Video.astro";

export { Embed, HtmlBlock, PTImage, Gallery, Video, Block, Break, Code, Columns, Iframe };
export const emdashComponents = {
  block: Block, mark: emdashMarkComponents,
  type: { embed: Embed, htmlBlock: HtmlBlock, table: Table, image: PTImage, gallery: Gallery, video: Video, break: Break, code: Code, columns: Columns, iframe: Iframe, button: Button, buttons: Buttons, cover: Cover, file: File, pullquote: Pullquote },
};
