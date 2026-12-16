// Test-only harness. Only runs in the disconnected portable acceptance sandbox.
#define OnInit ManagerInit
#define OnTimer ManagerTimer
#define OnDeinit ManagerDeinit
#include "HAWorkspace.mq5"
#undef OnInit
#undef OnTimer
#undef OnDeinit

int pass=0;
int OnInit(){
 if(StringFind(TerminalInfoString(TERMINAL_DATA_PATH),"\\data\\mt5-check")<0 || TerminalInfoInteger(TERMINAL_CONNECTED))return INIT_FAILED;
 started=TimeCurrent();
 return EventSetTimer(2)?INIT_SUCCEEDED:INIT_FAILED;
}
void OnTimer(){
 if(TerminalInfoInteger(TERMINAL_CONNECTED)||++pass>12){EventKillTimer();return;}
 string keys[]={"D1","H4","H1","M30","M15","M5"};
 int f=FileOpen("verify.tsv",FILE_WRITE|FILE_TXT|FILE_ANSI);
 if(f==INVALID_HANDLE)return;
 FileWriteString(f,"pass="+IntegerToString(pass)+"\r\n");
 for(int i=0;i<ArraySize(keys);i++){
  string key=keys[i],line="";
  ENUM_TIMEFRAMES tf=periodOf(key);
  // Inject a duplicate on one owned test chart only, after restart verification.
  if(pass==5 && key=="M15"){
   for(long c=ChartFirst();c>=0;c=ChartNext(c)){
    if(ObjectFind(c,"HA53_EURUSD_M15")<0)continue;
    int duplicate=iCustom("EURUSD",tf,"HAOverlay",20,C'59,130,246');
    if(duplicate!=INVALID_HANDLE){
     ChartIndicatorAdd(c,0,duplicate);
     Print("M15 main indicators after injection ",ChartIndicatorsTotal(c,0));
     IndicatorRelease(duplicate);
    }
   }
  }
  ResetLastError();
  bool ok=setup("EURUSD",key,20,50,14,14,30,70,C'59,130,246',C'245,158,11',line);
  int err=GetLastError();
  if(pass==1||pass==5||pass==10)Print("offline pass ",pass," ",line," ",ok);
  MqlRates b[];
  int count=CopyRates("EURUSD",tf,1,500,b);
  FileWriteString(f,(ok?line:key+"|error "+IntegerToString(err))+"|"+IntegerToString(count)+"\r\n");
  if(count<60)continue;
  int h=FileOpen(key+".csv",FILE_WRITE|FILE_CSV|FILE_ANSI,',');
  if(h==INVALID_HANDLE)continue;
  for(int j=0;j<count;j++)FileWrite(h,(long)b[j].time*1000,b[j].open,b[j].high,b[j].low,b[j].close);
  FileClose(h);
 }
 FileClose(f);
}
void OnDeinit(const int reason){EventKillTimer();}
