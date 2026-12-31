/**
 * A complete BPMN 2.0 example for the user guide: approval of a supplier invoice against the
 * Delegation of Authority (DOA). It shows a black-box partner pool with a message flow, two lanes, a message
 * start event, service and user tasks, an exclusive split with a default flow and its matching join, a
 * non-interrupting timer boundary event with an escalation end event, a data object and a data store.
 */
export const INVOICE_APPROVAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
  xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Defs_GuideExample" targetNamespace="http://al-ayuni.com/process-hub/guide">
  <bpmn:collaboration id="Collab">
    <bpmn:participant id="P_Supplier" name="Supplier" />
    <bpmn:participant id="P_Company" name="Al-Ayuni — Accounts payable" processRef="Proc" />
    <bpmn:messageFlow id="MF_Invoice" name="Invoice" sourceRef="P_Supplier" targetRef="Start" />
  </bpmn:collaboration>
  <bpmn:process id="Proc" isExecutable="false">
    <bpmn:laneSet id="LS">
      <bpmn:lane id="L_AP" name="Accountant, AP">
        <bpmn:flowNodeRef>Start</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_Capture</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_Match</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>G_Split</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>G_Join</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_Post</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="L_FM" name="Finance Manager">
        <bpmn:flowNodeRef>T_Approve</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>B_Timer</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>E_Escalated</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start" name="Supplier invoice received">
      <bpmn:outgoing>F1</bpmn:outgoing>
      <bpmn:messageEventDefinition id="Start_def" />
    </bpmn:startEvent>
    <bpmn:serviceTask id="T_Capture" name="Capture the invoice data">
      <bpmn:incoming>F1</bpmn:incoming>
      <bpmn:outgoing>F2</bpmn:outgoing>
      <bpmn:property id="T_Capture_in" name="__targetRef_placeholder" />
      <bpmn:dataInputAssociation id="DIA_Invoice">
        <bpmn:sourceRef>DO_Invoice</bpmn:sourceRef>
        <bpmn:targetRef>T_Capture_in</bpmn:targetRef>
      </bpmn:dataInputAssociation>
    </bpmn:serviceTask>
    <bpmn:userTask id="T_Match" name="Match the invoice to the PO and GRN">
      <bpmn:incoming>F2</bpmn:incoming>
      <bpmn:outgoing>F3</bpmn:outgoing>
    </bpmn:userTask>
    <bpmn:exclusiveGateway id="G_Split" name="Above the DOA limit?" default="F_No">
      <bpmn:incoming>F3</bpmn:incoming>
      <bpmn:outgoing>F_No</bpmn:outgoing>
      <bpmn:outgoing>F_Yes</bpmn:outgoing>
    </bpmn:exclusiveGateway>
    <bpmn:userTask id="T_Approve" name="Approve the invoice">
      <bpmn:incoming>F_Yes</bpmn:incoming>
      <bpmn:outgoing>F6</bpmn:outgoing>
    </bpmn:userTask>
    <bpmn:boundaryEvent id="B_Timer" name="2 working days" attachedToRef="T_Approve" cancelActivity="false">
      <bpmn:outgoing>F9</bpmn:outgoing>
      <bpmn:timerEventDefinition id="B_Timer_def" />
    </bpmn:boundaryEvent>
    <bpmn:endEvent id="E_Escalated" name="Finance Director alerted">
      <bpmn:incoming>F9</bpmn:incoming>
      <bpmn:escalationEventDefinition id="E_Escalated_def" />
    </bpmn:endEvent>
    <bpmn:exclusiveGateway id="G_Join">
      <bpmn:incoming>F_No</bpmn:incoming>
      <bpmn:incoming>F6</bpmn:incoming>
      <bpmn:outgoing>F7</bpmn:outgoing>
    </bpmn:exclusiveGateway>
    <bpmn:serviceTask id="T_Post" name="Post the invoice to Oracle">
      <bpmn:incoming>F7</bpmn:incoming>
      <bpmn:outgoing>F8</bpmn:outgoing>
      <bpmn:dataOutputAssociation id="DOA_Erp">
        <bpmn:targetRef>DS_Erp</bpmn:targetRef>
      </bpmn:dataOutputAssociation>
    </bpmn:serviceTask>
    <bpmn:endEvent id="End" name="Invoice posted">
      <bpmn:incoming>F8</bpmn:incoming>
    </bpmn:endEvent>
    <bpmn:dataObjectReference id="DO_Invoice" name="Supplier invoice" dataObjectRef="DO_Invoice_obj" />
    <bpmn:dataObject id="DO_Invoice_obj" />
    <bpmn:dataStoreReference id="DS_Erp" name="Oracle Fusion" />
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="T_Capture" />
    <bpmn:sequenceFlow id="F2" sourceRef="T_Capture" targetRef="T_Match" />
    <bpmn:sequenceFlow id="F3" sourceRef="T_Match" targetRef="G_Split" />
    <bpmn:sequenceFlow id="F_No" name="No" sourceRef="G_Split" targetRef="G_Join" />
    <bpmn:sequenceFlow id="F_Yes" name="Yes" sourceRef="G_Split" targetRef="T_Approve" />
    <bpmn:sequenceFlow id="F6" sourceRef="T_Approve" targetRef="G_Join" />
    <bpmn:sequenceFlow id="F7" sourceRef="G_Join" targetRef="T_Post" />
    <bpmn:sequenceFlow id="F8" sourceRef="T_Post" targetRef="End" />
    <bpmn:sequenceFlow id="F9" sourceRef="B_Timer" targetRef="E_Escalated" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D">
    <bpmndi:BPMNPlane id="PL" bpmnElement="Collab">
      <bpmndi:BPMNShape id="P_Supplier_di" bpmnElement="P_Supplier" isHorizontal="true">
        <dc:Bounds x="100" y="20" width="1180" height="60" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="P_Company_di" bpmnElement="P_Company" isHorizontal="true">
        <dc:Bounds x="100" y="130" width="1180" height="400" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="L_AP_di" bpmnElement="L_AP" isHorizontal="true">
        <dc:Bounds x="130" y="130" width="1150" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="L_FM_di" bpmnElement="L_FM" isHorizontal="true">
        <dc:Bounds x="130" y="330" width="1150" height="200" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Start_di" bpmnElement="Start">
        <dc:Bounds x="170" y="187" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="143" y="228" width="90" height="27" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T_Capture_di" bpmnElement="T_Capture">
        <dc:Bounds x="250" y="165" width="120" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T_Match_di" bpmnElement="T_Match">
        <dc:Bounds x="420" y="165" width="120" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="G_Split_di" bpmnElement="G_Split" isMarkerVisible="true">
        <dc:Bounds x="600" y="180" width="50" height="50" />
        <bpmndi:BPMNLabel><dc:Bounds x="580" y="146" width="90" height="27" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T_Approve_di" bpmnElement="T_Approve">
        <dc:Bounds x="700" y="380" width="120" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="B_Timer_di" bpmnElement="B_Timer">
        <dc:Bounds x="782" y="442" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="704" y="482" width="80" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="E_Escalated_di" bpmnElement="E_Escalated">
        <dc:Bounds x="900" y="482" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="944" y="486" width="90" height="27" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="G_Join_di" bpmnElement="G_Join" isMarkerVisible="true">
        <dc:Bounds x="900" y="180" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T_Post_di" bpmnElement="T_Post">
        <dc:Bounds x="1000" y="165" width="120" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_di" bpmnElement="End">
        <dc:Bounds x="1170" y="187" width="36" height="36" />
        <bpmndi:BPMNLabel><dc:Bounds x="1143" y="228" width="90" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DO_Invoice_di" bpmnElement="DO_Invoice">
        <dc:Bounds x="292" y="268" width="36" height="50" />
        <bpmndi:BPMNLabel><dc:Bounds x="334" y="286" width="80" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="DS_Erp_di" bpmnElement="DS_Erp">
        <dc:Bounds x="1035" y="370" width="50" height="50" />
        <bpmndi:BPMNLabel><dc:Bounds x="1020" y="425" width="80" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="MF_Invoice_di" bpmnElement="MF_Invoice">
        <di:waypoint x="188" y="80" /><di:waypoint x="188" y="187" />
        <bpmndi:BPMNLabel><dc:Bounds x="196" y="96" width="40" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="206" y="205" /><di:waypoint x="250" y="205" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="370" y="205" /><di:waypoint x="420" y="205" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F3_di" bpmnElement="F3"><di:waypoint x="540" y="205" /><di:waypoint x="600" y="205" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F_No_di" bpmnElement="F_No">
        <di:waypoint x="650" y="205" /><di:waypoint x="900" y="205" />
        <bpmndi:BPMNLabel><dc:Bounds x="760" y="187" width="20" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F_Yes_di" bpmnElement="F_Yes">
        <di:waypoint x="625" y="230" /><di:waypoint x="625" y="420" /><di:waypoint x="700" y="420" />
        <bpmndi:BPMNLabel><dc:Bounds x="632" y="236" width="24" height="14" /></bpmndi:BPMNLabel>
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F6_di" bpmnElement="F6"><di:waypoint x="820" y="420" /><di:waypoint x="925" y="420" /><di:waypoint x="925" y="230" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F7_di" bpmnElement="F7"><di:waypoint x="950" y="205" /><di:waypoint x="1000" y="205" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F8_di" bpmnElement="F8"><di:waypoint x="1120" y="205" /><di:waypoint x="1170" y="205" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F9_di" bpmnElement="F9"><di:waypoint x="800" y="478" /><di:waypoint x="800" y="500" /><di:waypoint x="900" y="500" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="DIA_Invoice_di" bpmnElement="DIA_Invoice"><di:waypoint x="310" y="268" /><di:waypoint x="310" y="245" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="DOA_Erp_di" bpmnElement="DOA_Erp"><di:waypoint x="1060" y="245" /><di:waypoint x="1060" y="370" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
