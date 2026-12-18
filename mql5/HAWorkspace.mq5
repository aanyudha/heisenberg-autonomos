// Chart manager only. Attach to a separate controller chart on a dedicated demo profile.
#property strict
string last="";
datetime started=0;
datetime startedGmt=0; // capture times are TimeGMT; never compare them with server time
string prefix="HA53_";
ENUM_TIMEFRAMES periodOf(string key){
 if(key=="M1")return PERIOD_M1;
 if(key=="M5")return PERIOD_M5;
 if(key=="M15")return PERIOD_M15;
 if(key=="M30")return PERIOD_M30;
 if(key=="H1")return PERIOD_H1;
 if(key=="H4")return PERIOD_H4;
 if(key=="D1")return PERIOD_D1;
 if(key=="W1")return PERIOD_W1;
 return PERIOD_CURRENT;
}
bool verified(long chart,string &names[]){
 if(ChartGetInteger(chart,CHART_MODE)!=CHART_CANDLES||ChartGetInteger(chart,CHART_WINDOWS_TOTAL)!=3)return false;
 for(int w=0;w<3;w++){
  int count=ChartIndicatorsTotal(chart,w);
  if(count!=(w==0?2:1))return false;
  for(int j=0;j<count;j++)
   if(ChartIndicatorName(chart,w,j)!=names[w==0?j:w+1])return false;
 }
 return true;
}
bool setup(string symbol,string key,int fast,int slow,int rsi,int atr,int low,int high,color blue,color orange,string &line){
 ENUM_TIMEFRAMES tf=periodOf(key);
 if(tf==PERIOD_CURRENT)return false;
 string mark=prefix+symbol+"_"+key;
 long chart=-1;
 for(long c=ChartFirst();c>=0;c=ChartNext(c)){
  if(c==ChartID()||ObjectFind(c,mark)<0)continue;
  if(chart>=0)return false;
  chart=c;
 }
 bool changed=false;
 if(chart<0){
  chart=ChartOpen(symbol,tf);
  if(chart<=0||!ObjectCreate(chart,mark,OBJ_LABEL,0,0,0))return false;
  ObjectSetString(chart,mark,OBJPROP_TEXT,"Heisenberg Autonomos "+key);
  changed=true;
 }
 string expert;
 if(!ChartGetString(chart,CHART_EXPERT_NAME,expert)||StringLen(expert)>0)return false;
 if(ObjectGetInteger(chart,mark,OBJPROP_YDISTANCE)!=22){
  ObjectSetInteger(chart,mark,OBJPROP_YDISTANCE,22);
  ObjectSetInteger(chart,mark,OBJPROP_XDISTANCE,8);
  ObjectSetInteger(chart,mark,OBJPROP_COLOR,clrSilver);
  changed=true;
 }
 if(ChartSymbol(chart)!=symbol||ChartPeriod(chart)!=tf){
  if(!ChartSetSymbolPeriod(chart,symbol,tf))return false;
  changed=true;
 }
 string names[4];
 names[0]=StringFormat("HA EMA %d %d",fast,(int)blue);
 names[1]=StringFormat("HA EMA %d %d",slow,(int)orange);
 names[2]=StringFormat("HA RSI %d %d %d",rsi,low,high);
 names[3]=StringFormat("HA ATR %d",atr);
 if(!verified(chart,names)){
  changed=true;
  if(!ChartSetInteger(chart,CHART_MODE,CHART_CANDLES))return false;
  for(int w=(int)ChartGetInteger(chart,CHART_WINDOWS_TOTAL)-1;w>=0;w--)
   for(int j=ChartIndicatorsTotal(chart,w)-1;j>=0;j--)
    if(!ChartIndicatorDelete(chart,w,ChartIndicatorName(chart,w,j)))return false;
  int handles[4];
  handles[0]=iCustom(symbol,tf,"HAOverlay",fast,blue);
  handles[1]=iCustom(symbol,tf,"HAOverlay",slow,orange);
  handles[2]=iCustom(symbol,tf,"HAMomentum",rsi,low,high,false);
  handles[3]=iCustom(symbol,tf,"HAMomentum",atr,low,high,true);
  bool ok=true;
  for(int k=0;k<4;k++){
   if(handles[k]==INVALID_HANDLE){ok=false;continue;}
   if(!ChartIndicatorAdd(chart,k<2?0:k-1,handles[k]))ok=false;
   IndicatorRelease(handles[k]);
  }
  ChartRedraw(chart);
  if(!ok||!verified(chart,names))return false;
 }
 if(ChartSymbol(chart)!=symbol||ChartPeriod(chart)!=tf)return false;
 if(changed&&!ChartSaveTemplate(chart,mark+".tpl"))return false;
 if(!ChartNavigate(chart,CHART_END,0))return false;
 ChartRedraw(chart);
 int first=(int)ChartGetInteger(chart,CHART_FIRST_VISIBLE_BAR);
 int bars=(int)ChartGetInteger(chart,CHART_VISIBLE_BARS);
 int rightIndex=first-bars+1;
 if(rightIndex<0)rightIndex=0;
 datetime visible=iTime(symbol,tf,rightIndex);
 datetime current=iTime(symbol,tf,0);
 if(visible<=0||current<=0||visible!=current)return false;
 string file=prefix+key+".png";
 datetime closed=iTime(symbol,tf,1);
 if(closed<=0)return false;
 string evidence=key+"|"+IntegerToString(closed)+"|"+DoubleToString(iClose(symbol,tf,1),8);
 for(int k=0;k<4;k++){
  int handle=ChartIndicatorGet(chart,k<2?0:k-1,names[k]);
  if(handle==INVALID_HANDLE)return false;
  double value[1];
  int n=CopyBuffer(handle,0,1,1,value);
  IndicatorRelease(handle);
  if(n!=1||!MathIsValidNumber(value[0])||value[0]==EMPTY_VALUE)return false;
  evidence+="|"+DoubleToString(value[0],8);
 }
 string capName=mark+"_CAP";
 datetime captured=(datetime)(long)GlobalVariableGet(capName);
 if(changed||!FileIsExist(file)||GlobalVariableGet(mark)!=double(closed)||GlobalVariableTime(mark)<started||captured<=startedGmt){
  if(FileIsExist(file)&&!FileDelete(file))return false;
  ChartRedraw(chart);
  if(!ChartScreenShot(chart,file,960,600,ALIGN_RIGHT))return false;
  captured=TimeGMT();
  GlobalVariableSet(mark,double(closed));
  GlobalVariableSet(capName,double(captured));
 }
 line=evidence+"|"+(changed?"prepared":"verified")+"|"+IntegerToString((long)visible)+"|"+IntegerToString((long)captured);
 return true;
}
#ifndef HA_SERVICE
int OnInit(){started=TimeCurrent();startedGmt=TimeGMT();return EventSetMillisecondTimer(350)?INIT_SUCCEEDED:INIT_FAILED;}
void OnDeinit(const int reason){EventKillTimer();}
#endif
void respond(string result){
 int file=FileOpen("HA53_reply.txt",FILE_WRITE|FILE_TXT|FILE_ANSI);
 if(file==INVALID_HANDLE)return;
 FileWriteString(file,result);
 FileClose(file);
}
void OnTimer(){
 if(AccountInfoInteger(ACCOUNT_TRADE_MODE)!=ACCOUNT_TRADE_MODE_DEMO||!TerminalInfoInteger(TERMINAL_CONNECTED))return;
 if(!FileIsExist("HA53_request.txt"))return;
 int f=FileOpen("HA53_request.txt",FILE_READ|FILE_TXT|FILE_ANSI);
 if(f==INVALID_HANDLE)return;
 string fields[];
 int count=StringSplit(FileReadString(f),'|',fields);
 FileClose(f);
 if(count<3||count>20||fields[0]==last||StringLen(fields[0])!=32||MathAbs((long)TimeGMT()-StringToInteger(fields[1]))>10)return;
 string clocks=fields[0]+"\r\nclock|"+IntegerToString(TimeCurrent())+"|"+IntegerToString(TimeTradeServer())+"|"+IntegerToString(TimeGMT())+"|"+IntegerToString(TimeLocal());
 if(count==3&&fields[2]=="CLOCK"){last=fields[0];respond(clocks);return;}
 if(count<13)return;
 for(int i=4;i<=7;i++)if(StringToInteger(fields[i])<2||StringToInteger(fields[i])>200)return;
 if(StringToInteger(fields[4])>=StringToInteger(fields[5])||StringToInteger(fields[8])<=0||
    StringToInteger(fields[8])>=50||StringToInteger(fields[9])<=50||StringToInteger(fields[9])>=100)return;
 string symbol=fields[2];
 if(StringFind(symbol,"EURUSD")!=0||StringLen(symbol)>18||StringFind(symbol,"/")>=0||StringFind(symbol,"\\")>=0||StringFind(symbol,":")>=0||!SymbolSelect(symbol,true))return;
 last=fields[0];
 string result=clocks;
 for(int i=12;i<count;i++){
  string line="";
  if(!setup(symbol,fields[i],(int)StringToInteger(fields[4]),(int)StringToInteger(fields[5]),(int)StringToInteger(fields[6]),(int)StringToInteger(fields[7]),(int)StringToInteger(fields[8]),(int)StringToInteger(fields[9]),(color)StringToInteger(fields[10]),(color)StringToInteger(fields[11]),line))line="error";
  result+="\r\n"+line;
 }
 respond(result);
}
