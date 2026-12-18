// Alternative to the controller EA. Run one instance only.
#property service
#define HA_SERVICE
#define OnTimer PollWorkspace
#include "HAWorkspace.mq5"
#undef OnTimer
void OnStart(){
 started=TimeCurrent();
 startedGmt=TimeGMT();
 while(!IsStopped()){
  PollWorkspace();
  Sleep(350);
 }
}
