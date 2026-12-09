module counter #(parameter WIDTH = 8) (
  input wire clk,
  input wire rst,
  output reg [WIDTH-1:0] count
);
  initial count = 0;
  always @(posedge clk) begin
    if (rst) count <= 0;
    else count <= count + 1;
  end
endmodule

module tb;
  reg clk = 0, rst = 1;
  wire [7:0] count;
  counter #(.WIDTH(8)) dut (.clk(clk), .rst(rst), .count(count));
  always #5 clk = ~clk;
  initial begin
    #12 rst = 0;
    #120;
    $display("COUNT=%0d", count);
    $finish;
  end
endmodule
