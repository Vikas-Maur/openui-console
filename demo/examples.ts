export const examples = {
  Traffic: `root = Card([header, chart, stats, actions])

$range = "7d"
header = CardHeader("Site traffic", "Unique visitors")
days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]
week = [1240, 2180, 1640, 3020, 2490, 3720, 4250]
month = [6100, 7480, 5970, 8200, 9300, 8340, 16700]

visits = $range == "7d" ? week : month
labels = $range == "7d" ? days : dates
dates = ["1","5","10","15","20","25","30"]
chart = AreaChart(labels, [series], "natural")
series = Series("Visitors", visits)

stats = Table([source, users, share])
source = Col("Source", ["Direct","Search","Social"])
users = Col("Visitors", $range == "7d" ? [8320,6210,4010] : [25430,22340,14320])
share = Col("Share", $range == "7d" ? ["45%","33%","22%"] : ["41%","36%","23%"])

actions = Buttons([weekly, monthly])
weekly = Button("7 days", @Set($range, "7d"))
monthly = Button("30 days", @Set($range, "30d"))`,
  Laptops: `root = Card([heading, compare, price, filters])
$pro = false
heading = CardHeader("Laptops under ₹1 lakh", "Sample prices · INR")
names = $pro ? ["Aero 14","Forge 16"] : ["Aero 14","Lite 13","Forge 16"]
prices = $pro ? [79900,94500] : [79900,62500,94500]
memory = $pro ? ["16 GB","32 GB"] : ["16 GB","8 GB","32 GB"]
compare = Table([Col("Laptop",names),Col("RAM",memory),Col("Price",prices)])
price = BarChart(names,[Series("Price",prices)])
filters = Buttons([all, ram])
all = Button("All models", @Set($pro,false))
ram = Button("16 GB or more", @Set($pro,true))`,
  Booking: `root = Card([title, form, result])
$sent = false
title = CardHeader("Book a workshop", "A local form demo. No email is sent.")
form = Form("booking", Buttons([submit]), [person,workshop,seats])
person = FormControl("Your email", email)
email = Input("email","you@example.org","email",{required:true})
workshop = FormControl("Workshop", topic)
topic = Select("topic", choices, "Choose a topic", {required:true})
choices = [SelectItem("ui","OpenUI basics"),SelectItem("tools","Tool calls")]
seats = FormControl("Seats", Slider("seats","discrete",1,5,1,[1]))
submit = Button("Confirm booking",Action([@Set($sent,true),@ToAssistant("Booking saved locally")]))
result = $sent ? Callout("success","Confirmed","Your sample booking is saved for this session.") : null`,
  Portfolio: `root = Card([header,tabs,more])
header = CardHeader("Portfolio", "Sample allocation · $12,500")
tabs = Tabs([mix, returns])
mix = TabItem("mix","Allocation",[donut])
returns = TabItem("returns","Performance",[trend])
donut = PieChart(["Stocks","Bonds","Cash"],[60,25,15],"donut")
trend = LineChart(["Jan","Feb","Mar","Apr","May"],[Series("Balance",[8800,9600,9100,11300,12500])])
more = Accordion([fees, risk])
fees = AccordionItem("fees","Fund fees",[TextContent("0.15% per year")])
risk = AccordionItem("risk","Risk profile",[TextContent("This example uses fictional holdings.")])`,
  Inventory: `root = Card([header,stock])
header = CardHeader("Studio inventory","Edit a quantity, then save changes.")
columns = [{type:"text",key:"name",header:"Item"},{type:"number",key:"qty",header:"Stock"}]
rows = [{id:"a",values:["Headphones",12]},{id:"b",values:["Keyboard",8]}]
stock = EditableTable("stock",columns,rows)`,
  Queries: `root = data.region == $region ? Card([header, regions, verdict]) : pending
$region = "east"
header = CardHeader("Which region meets the 50 ms target?", "Simulated API latency · 95th percentile")
regions = Buttons([east, west])
east = Button("US East", @Set($region,"east"))
west = Button("US West", @Set($region,"west"))
data = Query("health",{region:$region},{region:"",latency:0})
name = $region == "east" ? "US East" : "US West"
pending = TextContent("Checking " + name + "…", "small")
summary = name + " · " + data.latency + " ms"
verdict = data.latency <= 50 ? Callout("success",summary,"Within target") : Callout("warning",summary,"Over target")`,
} as const
export type Example = keyof typeof examples

export function matchExample(prompt: string): Example | undefined {
  const text = prompt.toLowerCase()
  if (/\b(laptops?|computers?|ram|notebooks?)\b/.test(text)) return 'Laptops'
  if (/\b(book|booking|forms?|sign[ -]?up|workshops?|email|reserve)\b/.test(text)) return 'Booking'
  if (/\b(portfolio|pie|donut|invest(?:ment|ments|ing)?|allocation)\b/.test(text)) return 'Portfolio'
  if (/\b(stock|inventory|edit|quantit(?:y|ies))\b/.test(text)) return 'Inventory'
  if (/\b(latency|health|api|quer(?:y|ies)|regions?)\b/.test(text)) return 'Queries'
  if (/\b(traffic|visitors?|analytics|area|charts?|dashboard)\b/.test(text)) return 'Traffic'
}
