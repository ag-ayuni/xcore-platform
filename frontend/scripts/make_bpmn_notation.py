"""Builds public/bpmn-notation.bpmn — the BPMN 2.0 notation reference shown in the app. Run: python3 scripts/make_bpmn_notation.py"""
from xml.sax.saxutils import escape
E=lambda s: escape(s,{'"':'&quot;'})
els=[]; shapes=[]; edges=[]
X0, Y0 = 235, 60
ROW_H = 150
COL = 135
rows = []
def row(title, items): rows.append((title, items))
# item: (id, tag, name, extra_xml, attrs, kind) kind: task/event/gateway/data/annot
T=lambda i,tag,name,inner="",attrs="": (i,tag,name,inner,attrs,"task")
EV=lambda i,tag,name,inner="",attrs="": (i,tag,name,inner,attrs,"event")
G=lambda i,tag,name: (i,tag,name,"","","gateway")
d=lambda kind,i: f'<bpmn:{kind}EventDefinition id="{i}_d" />'
row("Activities", [T("a1","task","Task"),T("a2","userTask","User task"),T("a3","serviceTask","Service (system) task"),T("a4","manualTask","Manual task"),T("a5","scriptTask","Script task"),T("a6","businessRuleTask","Business rule task"),T("a7","sendTask","Send task"),T("a8","receiveTask","Receive task"),T("a9","callActivity","Call activity"),T("a10","subProcess","Sub-process (collapsed)")])
row("Activity markers", [T("m1","task","Loop",'<bpmn:standardLoopCharacteristics id="m1_l" />'),T("m2","task","Multi-instance (parallel)",'<bpmn:multiInstanceLoopCharacteristics id="m2_l" />'),T("m3","task","Multi-instance (sequential)",'<bpmn:multiInstanceLoopCharacteristics id="m3_l" isSequential="true" />'),T("m4","subProcess","Event sub-process",'', ' triggeredByEvent="true"'),T("m5","transaction","Transaction"),T("m6","adHocSubProcess","Ad-hoc sub-process")])
row("Start events", [EV("s1","startEvent","None"),EV("s2","startEvent","Message",d("message","s2")),EV("s3","startEvent","Timer",d("timer","s3")),EV("s4","startEvent","Signal",d("signal","s4")),EV("s5","startEvent","Conditional",'<bpmn:conditionalEventDefinition id="s5_d"><bpmn:condition xsi:type="bpmn:tFormalExpression" /></bpmn:conditionalEventDefinition>')])
row("Intermediate events", [EV("i1","intermediateCatchEvent","Message (catch)",d("message","i1")),EV("i2","intermediateCatchEvent","Timer (wait)",d("timer","i2")),EV("i3","intermediateCatchEvent","Signal (catch)",d("signal","i3")),EV("i4","intermediateCatchEvent","Conditional",'<bpmn:conditionalEventDefinition id="i4_d"><bpmn:condition xsi:type="bpmn:tFormalExpression" /></bpmn:conditionalEventDefinition>'),EV("i5","intermediateCatchEvent","Link (catch)",'<bpmn:linkEventDefinition id="i5_d" name="A" />'),EV("i6","intermediateThrowEvent","None (milestone)"),EV("i7","intermediateThrowEvent","Message (throw)",d("message","i7")),EV("i8","intermediateThrowEvent","Signal (throw)",d("signal","i8")),EV("i9","intermediateThrowEvent","Escalation",d("escalation","i9")),EV("i10","intermediateThrowEvent","Compensation",d("compensate","i10")),EV("i11","intermediateThrowEvent","Link (throw)",'<bpmn:linkEventDefinition id="i11_d" name="A" />')])
row("Boundary events", [T("b1","task","Timer — interrupting"),T("b2","task","Timer — non-interrupting"),T("b3","task","Error"),T("b4","task","Escalation"),T("b5","task","Message"),T("b6","task","Signal — non-interrupting"),T("b7","task","Conditional"),T("b8","task","Compensation")])
boundary=[("b1","timer",True),("b2","timer",False),("b3","error",True),("b4","escalation",True),("b5","message",True),("b6","signal",False),("b7","conditional",True),("b8","compensate",True)]
row("End events", [EV("e1","endEvent","None"),EV("e2","endEvent","Message",d("message","e2")),EV("e3","endEvent","Error",d("error","e3")),EV("e4","endEvent","Escalation",d("escalation","e4")),EV("e5","endEvent","Signal",d("signal","e5")),EV("e6","endEvent","Terminate",d("terminate","e6")),EV("e7","endEvent","Compensation",d("compensate","e7"))])
row("Gateways", [G("g1","exclusiveGateway","Exclusive (XOR)"),G("g2","inclusiveGateway","Inclusive (OR)"),G("g3","parallelGateway","Parallel (AND)"),G("g4","eventBasedGateway","Event-based"),G("g5","complexGateway","Complex")])
row("Data & artifacts", [("d1","dataObjectReference","Data object","",' dataObjectRef="d1_o"',"data"),("d2","dataStoreReference","Data store","","","store"),("d3","textAnnotation","","<bpmn:text>Text annotation</bpmn:text>","","annot")])
row("Flows", [T("f1","task","Step A"),T("f2","task","Step B"),G("f3","exclusiveGateway","Default flow"),T("f4","task","Conditional flow"),T("f5","task","Step C"),T("f6","sendTask","Send to partner")])

y = Y0 + 20
pos = {}
label_y = {}
for title, items in rows:
    x = X0
    label_y[title]=y
    for (i,tag,name,inner,attrs,kind) in items:
        if kind=="task": w,h=110,70
        elif kind=="event": w,h=36,36
        elif kind=="gateway": w,h=50,50
        elif kind=="data": w,h=36,50
        elif kind=="store": w,h=50,50
        else: w,h=140,40
        cy = y + 45
        pos[i]=(x+(COL-20-w)/2 if kind!="task" else x, cy-h/2, w, h, kind, tag)
        x += COL
    y += ROW_H
# elements
for title, items in rows:
    for (i,tag,name,inner,attrs,kind) in items:
        if kind=="annot":
            els.append(f'<bpmn:textAnnotation id="{i}">{inner}</bpmn:textAnnotation>'); continue
        if kind=="data":
            els.append(f'<bpmn:dataObject id="{i}_o" />')
        if kind=="store":
            els.append(f'<bpmn:dataStoreReference id="{i}" name="{E(name)}" />'); continue
        els.append(f'<bpmn:{tag} id="{i}" name="{E(name)}"{attrs}>{inner}</bpmn:{tag}>')
for host,kind,intr in boundary:
    inner = '<bpmn:conditionalEventDefinition id="bb_%s_d"><bpmn:condition xsi:type="bpmn:tFormalExpression" /></bpmn:conditionalEventDefinition>'%host if kind=="conditional" else f'<bpmn:{kind}EventDefinition id="bb_{host}_d" />'
    els.append(f'<bpmn:boundaryEvent id="bb_{host}" attachedToRef="{host}" cancelActivity="{"true" if intr else "false"}">{inner}</bpmn:boundaryEvent>')
    hx,hy,hw,hh,_,_ = pos[host]
    pos["bb_"+host]=(hx+hw-46, hy+hh-18, 36, 36, "event", "boundaryEvent")
# flows row: f1->f2 seq, f2->f3, f3->f4 (cond via gateway? default), f3->f5 default; conditional flow from f4 to f5
flows=[("sf1","f1","f2",""),("sf2","f2","f3",""),("sf3","f3","f4","Yes"),("sf4","f3","f5","Default"),("sf5","f4","f5","If late"),("sf6","f5","f6","")]
els=[e.replace('<bpmn:exclusiveGateway id="f3" name="Default flow">','<bpmn:exclusiveGateway id="f3" name="Default flow" default="sf4">') for e in els]
for fid,s,t,n in flows:
    cond = '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">late</bpmn:conditionExpression>' if fid in ("sf3","sf5") else ""
    els.append(f'<bpmn:sequenceFlow id="{fid}" name="{n}" sourceRef="{s}" targetRef="{t}">{cond}</bpmn:sequenceFlow>')
els.append('<bpmn:association id="as1" sourceRef="d3" targetRef="a1" />') if False else None
# lanes: the first five rows in lane 1, the rest in lane 2
lane_rows = {1: [t for t,_ in rows[:5]], 2: [t for t,_ in rows[5:]]}
ids_by_row = {t:[i for (i,*_r) in items] for t,items in rows}
lane_refs = {k: [i for t in v for i in ids_by_row[t] if pos.get(i, (0,0,0,0,"annot"))[4] not in ("annot",)] for k,v in lane_rows.items()}
lane_refs[1] += [f"bb_{h}" for h,_,_ in boundary]
split_y = label_y[rows[5][0]] - 20
# DI
pool_w = X0 + 11*COL + 40 - 160
pool_h = y - Y0 + 10
shapes.append(f'<bpmndi:BPMNShape id="pool_di" bpmnElement="pool" isHorizontal="true"><dc:Bounds x="160" y="{Y0}" width="{pool_w}" height="{pool_h}" /></bpmndi:BPMNShape>')
shapes.append(f'<bpmndi:BPMNShape id="lane1_di" bpmnElement="lane1" isHorizontal="true"><dc:Bounds x="190" y="{Y0}" width="{pool_w-30}" height="{split_y-Y0}" /></bpmndi:BPMNShape>')
shapes.append(f'<bpmndi:BPMNShape id="lane2_di" bpmnElement="lane2" isHorizontal="true"><dc:Bounds x="190" y="{split_y}" width="{pool_w-30}" height="{Y0+pool_h-split_y}" /></bpmndi:BPMNShape>')
partner_y = Y0 + pool_h + 60
shapes.append(f'<bpmndi:BPMNShape id="partner_di" bpmnElement="partner" isHorizontal="true"><dc:Bounds x="160" y="{partner_y}" width="{pool_w}" height="60" /></bpmndi:BPMNShape>')
for i,(x,yy,w,h,kind,tag) in pos.items():
    extra = ' isExpanded="false"' if tag in ("subProcess","transaction","adHocSubProcess") else ""
    extra += ' isMarkerVisible="true"' if tag=="exclusiveGateway" else ""
    lab = ""
    if kind in ("event","gateway","data","store"):
        lab=f'<bpmndi:BPMNLabel><dc:Bounds x="{x+w/2-55}" y="{yy+h+4}" width="110" height="27" /></bpmndi:BPMNLabel>'
    if tag=="boundaryEvent": lab=""
    shapes.append(f'<bpmndi:BPMNShape id="{i}_di" bpmnElement="{i}"{extra}><dc:Bounds x="{x}" y="{yy}" width="{w}" height="{h}" />{lab}</bpmndi:BPMNShape>')
def mid(i,side):
    x,yy,w,h,_,_=pos[i]
    return {"r":(x+w,yy+h/2),"l":(x,yy+h/2),"b":(x+w/2,yy+h),"t":(x+w/2,yy)}[side]
fl = {"sf1":[mid("f1","r"),mid("f2","l")],"sf2":[mid("f2","r"),mid("f3","l")],"sf3":[mid("f3","r"),mid("f4","l")],
      "sf4":[mid("f3","b"),(mid("f3","b")[0],mid("f5","b")[1]+25),(mid("f5","b")[0],mid("f5","b")[1]+25),mid("f5","b")],
      "sf5":[mid("f4","r"),mid("f5","l")],"sf6":[mid("f5","r"),mid("f6","l")]}
for fid,pts in fl.items():
    w="".join(f'<di:waypoint x="{a}" y="{b}" />' for a,b in pts)
    name=[n for f,_,_,n in flows if f==fid][0]
    lx,ly=pts[0]
    edges.append(f'<bpmndi:BPMNEdge id="{fid}_di" bpmnElement="{fid}">{w}<bpmndi:BPMNLabel><dc:Bounds x="{lx+6}" y="{ly-18}" width="50" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>')
# message flow from send task a7 to partner
ax,ay = mid("f6","b")
# row titles as text annotations at the left
for idx,(title,_) in enumerate(rows):
    tid=f"rowtitle{idx}"
    els.append(f'<bpmn:textAnnotation id="{tid}"><bpmn:text>{E(title)}</bpmn:text></bpmn:textAnnotation>')
    shapes.append(f'<bpmndi:BPMNShape id="{tid}_di" bpmnElement="{tid}"><dc:Bounds x="215" y="{label_y[title]-14}" width="160" height="24" /></bpmndi:BPMNShape>')
xml=f'''<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="notation" targetNamespace="http://al-ayuni.com/process-hub" exporter="The Process Hub" exporterVersion="2.7">
  <bpmn:collaboration id="collab"><bpmn:participant id="pool" name="Pool (the process) — lanes hold the roles" processRef="P_notation" /><bpmn:participant id="partner" name="External partner (black-box pool)" /><bpmn:messageFlow id="mf1" name="Message flow" sourceRef="f6" targetRef="partner" /></bpmn:collaboration>
  <bpmn:process id="P_notation" name="BPMN 2.0 notation" isExecutable="false">
    <bpmn:laneSet id="ls"><bpmn:lane id="lane1" name="Lane (role) 1">{"".join(f"<bpmn:flowNodeRef>{i}</bpmn:flowNodeRef>" for i in lane_refs[1])}</bpmn:lane><bpmn:lane id="lane2" name="Lane (role) 2">{"".join(f"<bpmn:flowNodeRef>{i}</bpmn:flowNodeRef>" for i in lane_refs[2] if not i.startswith("d"))}</bpmn:lane></bpmn:laneSet>
    {chr(10).join("    "+e for e in els if e)}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="collab">
    {chr(10).join(shapes+edges)}
    <bpmndi:BPMNEdge id="mf1_di" bpmnElement="mf1"><di:waypoint x="{ax}" y="{ay}" /><di:waypoint x="{ax}" y="{partner_y}" /></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>
'''
open(__import__("pathlib").Path(__file__).resolve().parent.parent / "public" / "bpmn-notation.bpmn","w").write(xml)

print(len(xml))
