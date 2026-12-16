#property indicator_chart_window
#property indicator_buffers 1
#property indicator_plots 1
#property indicator_type1 DRAW_LINE
input int PeriodEMA=20;
input color LineColor=C'59,130,246';
double Data[];
int handle;
int OnInit(){
 handle=iMA(_Symbol,_Period,PeriodEMA,0,MODE_EMA,PRICE_CLOSE);
 if(handle==INVALID_HANDLE)return INIT_FAILED;
 SetIndexBuffer(0,Data,INDICATOR_DATA);
 PlotIndexSetInteger(0,PLOT_LINE_COLOR,LineColor);
 IndicatorSetString(INDICATOR_SHORTNAME,StringFormat("HA EMA %d %d",PeriodEMA,(int)LineColor));
 return INIT_SUCCEEDED;
}
int OnCalculate(const int total,const int prev,const int begin,const double &price[]){
 int count=prev==0||prev>total?total:total-prev+1;
 if(CopyBuffer(handle,0,0,count,Data)!=count)return 0;
 return total;
}
void OnDeinit(const int reason){IndicatorRelease(handle);}
