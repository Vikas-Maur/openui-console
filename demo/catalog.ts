// Each example is a runnable OpenUI program. Child-only components appear
// inside a parent, so tests exercise their actual contribution to output.
const series = '["Mon","Tue","Wed"],[Series("Visits",[12,19,16]),Series("Orders",[8,11,14])]'
const slices = '["Direct","Search","Social"],[45,33,22]'
const scatter = 'ScatterChart([ScatterSeries("Time",[Point(1,5),Point(3,8),Point(5,4)])])'
const form = 'Form("profile",Buttons([Button("Save")]),[FormControl("Name",Input("name","Your name"))])'
const select = 'Select("city",[SelectItem("del","Delhi"),SelectItem("blr","Bengaluru")],"Destination")'
const check = 'CheckBoxGroup("prefs",[CheckBoxItem("Updates","Weekly","updates",true)])'
const radio = 'RadioGroup("seat",[RadioItem("Window","Left","w"),RadioItem("Aisle","Right","a")],"w")'
const toggle = 'SwitchGroup("display",[SwitchItem("Dark mode","Theme","dark",true)])'
const chips = 'Chips("tags","multiple",[ChipItem("a","Art"),ChipItem("b","Music")])'
const options = 'OptionCards("plan","single",[OptionCard("free","Free"),OptionCard("pro","Pro")])'
const tabs =
  'Tabs([TabItem("one","First",[TextContent("First panel")]),TabItem("two","Second",[TextContent("Second panel")])])'
const accordion = 'Accordion([AccordionItem("cost","Price",[TextContent("Free")])])'
const steps = 'Steps([StepsItem("Prepare","Create a branch"),StepsItem("Publish","Push changes")])'
const list = 'ListBlock([ListItem("Keyboard","In stock"),ListItem("Monitor","Sold out")],"number")'
const table = 'Table([Col("Plan",["Free","Pro"]),Col("Price",[0,19])])'
const snippets =
  'SnippetCardBlock([SnippetCardItem("one",IconText(Icon("sun"),"info","m","Monday"),BoldText("text","Warm")),SnippetCardItem("two",IconText(Icon("cloud"),"info","m","Tuesday"),BoldText("text","Cool"))])'
const overview =
  'OverviewCardBlock([OverviewCardItem("a",Text("text","Orders"),MetricIndicatorInline("210")),OverviewCardItem("b",Text("text","Returns"),MetricIndicatorInline("12"))])'
const context =
  'ContextCardBlock([ContextCardItem("a","Today","In the office"),ContextCardItem("b","Tomorrow","Remote")])'
const composite =
  'CompositeCardBlock([CompositeCardItem("a",Text("text","Pencil"),[BoldText("text","Graphite")]),CompositeCardItem("b",Text("text","Pen"),[BoldText("text","Ink")])])'
const visual =
  'VisualCardBlock([VisualCardItem(BoldText("text","Forest")),VisualCardItem(BoldText("text","Ocean"))])'
const sample: Record<string, string> = {
  Card: 'Card([CardHeader("Card"),TextContent("Hello")])',
  CardHeader: 'CardHeader("Title","Subtitle")',
  TextContent: 'TextContent("Hello from OpenUI")',
  MarkDownRenderer: 'MarkDownRenderer("# Note\\nAn **important** update")',
  Callout: 'Callout("success","Saved","Your draft is ready.")',
  TextCallout: 'TextCallout("info","Tip","Open the console.")',
  Image: 'Image("Daybreak","https://example.org/dawn.jpg")',
  ImageBlock: 'ImageBlock("https://example.org/dawn.jpg","Daybreak")',
  ImageGallery: 'ImageGallery([{src:"https://example.org/dawn.jpg",alt:"Dawn"}])',
  CodeBlock: 'CodeBlock("js","console.table(rows)")',
  InlineHeader: 'InlineHeader("Orders","This month")',
  Table: table,
  Col: table,
  EditableTable:
    'EditableTable("items",[{type:"number",key:"qty",header:"Quantity"}],[{id:"a",values:[5]}])',
  BarChart: 'BarChart(' + series + ')',
  LineChart: 'LineChart(' + series + ')',
  AreaChart: 'AreaChart(' + series + ')',
  RadarChart: 'RadarChart(' + series + ')',
  HorizontalBarChart: 'HorizontalBarChart(' + series + ')',
  Series: 'LineChart(' + series + ')',
  PieChart: 'PieChart(' + slices + ')',
  RadialChart: 'RadialChart(' + slices + ')',
  SingleStackedBarChart: 'SingleStackedBarChart(' + slices + ')',
  Slice: 'Slice("Direct",45)',
  ScatterChart: scatter,
  ScatterSeries: scatter,
  Point: scatter,
  Form: form,
  FormControl: form,
  Label: 'Label("Name")',
  Input: 'Input("name","Name")',
  TextArea: 'TextArea("notes","Notes")',
  Select: select,
  SelectItem: select,
  DatePicker: 'DatePicker("date","single")',
  Slider: 'Slider("level","discrete",0,10,1,[4])',
  CheckBoxGroup: check,
  CheckBoxItem: check,
  RadioGroup: radio,
  RadioItem: radio,
  SwitchGroup: toggle,
  SwitchItem: toggle,
  ChipItem: chips,
  Chips: chips,
  OptionCards: options,
  OptionCard: options,
  Button: 'Button("Choose")',
  Buttons: 'Buttons([Button("One"),Button("Two")])',
  IconButton: 'IconButton("Search",Icon("search"))',
  Stack: 'Stack([TextContent("Top"),TextContent("Bottom")])',
  Tabs: tabs,
  TabItem: tabs,
  Accordion: accordion,
  AccordionItem: accordion,
  Steps: steps,
  StepsItem: steps,
  Carousel: 'Carousel([[TextContent("First")],[TextContent("Second")]])',
  Separator: 'Separator()',
  TagBlock: 'TagBlock(["OpenUI","Browser"])',
  Tag: 'Tag("Verified")',
  Icon: 'Icon("star")',
  EntityList: 'EntityList([{left:"Ship to",right:"Delhi"}])',
  ListBlock: list,
  ListItem: list,
  Text: 'Text("text","Regular")',
  BoldText: 'BoldText("text","Bold")',
  IconText: 'IconText(Icon("sun"),"info","m","Sunny")',
  ImageText: 'ImageText("https://example.org/dawn.jpg","Dawn","Daybreak")',
  ImageTextLarge: 'ImageTextLarge("https://example.org/dawn.jpg","Dawn","Daybreak")',
  MetricIndicatorInline: 'MetricIndicatorInline("$210","orders",{direction:"up",value:8})',
  MetricIndicatorWithStrikethrough: 'MetricIndicatorWithStrikethrough("$19","sale","$25")',
  SnippetCardBlock: snippets,
  SnippetCardItem: snippets,
  OverviewCardBlock: overview,
  OverviewCardItem: overview,
  ContextCardBlock: context,
  ContextCardItem: context,
  CompositeCardBlock: composite,
  CompositeCardItem: composite,
  VisualCardBlock: visual,
  VisualCardItem: visual,
  Modal: 'Modal("Review",$open,[TextContent("Your changes")])\n$open = true',
}
export function componentSource(name: string) {
  if (!Object.hasOwn(sample, name)) throw new Error('Unknown component ' + name)
  return 'root = ' + sample[name]
}
