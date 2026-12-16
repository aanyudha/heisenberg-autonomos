#property indicator_separate_window
#property indicator_buffers 1
#property indicator_plots 1
#property indicator_type1 DRAW_LINE
#property indicator_color1 clrMediumTurquoise
input int Length=14;
input int Lower=30;
input int Upper=70;
input bool Volatility=false;
double Data[];
int handle;
int OnInit(){
 handle=Volatility?iATR(_Symbol,_Period,Length):iRSI(_Symbol,_Period,Length,PRICE_CLOSE);
 if(handle==INVALID_HANDLE)return INIT_FAILED;
 SetIndexBuffer(0,Data,INDICATOR_DATA);
 if(!Volatility){
  IndicatorSetInteger(INDICATOR_LEVELS,2);
  IndicatorSetDouble(INDICATOR_LEVELVALUE,0,Lower);
  IndicatorSetDouble(INDICATOR_LEVELVALUE,1,Upper);
  IndicatorSetDouble(INDICATOR_MINIMUM,0);
  IndicatorSetDouble(INDICATOR_MAXIMUM,100);
 }
 IndicatorSetString(INDICATOR_SHORTNAME,Volatility?StringFormat("HA ATR %d",Length):StringFormat("HA RSI %d %d %d",Length,Lower,Upper));
 return INIT_SUCCEEDED;
}
int OnCalculate(const int total,const int prev,const int begin,const double &price[]){
 int count=prev==0||prev>total?total:total-prev+1;
 if(CopyBuffer(handle,0,0,count,Data)!=count)return 0;
 return total;
}
void OnDeinit(const int reason){IndicatorRelease(handle);}
